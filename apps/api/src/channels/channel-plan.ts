import type { ChannelListing, ChannelOrder } from './channel.types';

/** Pure rules of the stock dry run (no Prisma, no HTTP) so they are unit-tested. */

export interface CatalogueItem {
  id: string;
  sku: string | null;
  barcode: string | null;
  title: string;
  /** Units free to sell online. */
  available: number;
  preorder: boolean;
}

export type ProblemReason =
  | 'NO_SKU'          // the listing has no seller SKU
  | 'NOT_FOUND'       // the SKU is not in the back-office
  | 'AMBIGUOUS'       // the SKU fits more than one release
  | 'DUPLICATE'       // one release is listed more than once: each listing would offer the same units
  | 'PREORDER';       // stock is 0 until it arrives; pushing that would close the listing

export interface StockChange { listing: ChannelListing; releaseId: string; from: number; to: number }
export interface StockProblem { listing: ChannelListing; reason: ProblemReason }
export interface StockPlan {
  changes: StockChange[];
  unchanged: number;
  problems: StockProblem[];
  /** In stock in the shop but not listed on this channel. */
  notListed: CatalogueItem[];
}

const norm = (s: string | null | undefined) => s?.trim().toUpperCase() || null;

type Match = { item: CatalogueItem } | { reason: 'NO_SKU' | 'NOT_FOUND' | 'AMBIGUOUS'; hits: CatalogueItem[] };

/** Look a seller SKU up by back-office SKU first, then by barcode. */
export function skuMatcher(catalogue: CatalogueItem[]): (sku: string | null) => Match {
  const index = (key: (i: CatalogueItem) => string | null) => {
    const map = new Map<string, CatalogueItem[]>();
    for (const item of catalogue) {
      const k = norm(key(item));
      if (k) map.set(k, [...(map.get(k) ?? []), item]);
    }
    return map;
  };
  const bySku = index(i => i.sku);
  const byBarcode = index(i => i.barcode);
  return sku => {
    const k = norm(sku);
    if (!k) return { reason: 'NO_SKU', hits: [] };
    const hits = bySku.get(k) ?? byBarcode.get(k) ?? [];
    if (hits.length === 0) return { reason: 'NOT_FOUND', hits };
    return hits.length === 1 ? { item: hits[0] } : { reason: 'AMBIGUOUS', hits };
  };
}

export function planStock(catalogue: CatalogueItem[], listings: ChannelListing[]): StockPlan {
  const match = skuMatcher(catalogue);
  const matched = listings.map(listing => ({ listing, result: match(listing.sellerSku) }));
  const listedTimes = new Map<string, number>();
  for (const { result } of matched) {
    if ('item' in result) listedTimes.set(result.item.id, (listedTimes.get(result.item.id) ?? 0) + 1);
  }

  const plan: StockPlan = { changes: [], unchanged: 0, problems: [], notListed: [] };
  for (const { listing, result } of matched) {
    if (!('item' in result)) { plan.problems.push({ listing, reason: result.reason }); continue; }
    const { item } = result;
    if (listedTimes.get(item.id)! > 1) { plan.problems.push({ listing, reason: 'DUPLICATE' }); continue; }
    if (item.preorder) { plan.problems.push({ listing, reason: 'PREORDER' }); continue; }
    const to = Math.max(0, item.available);
    if (to === listing.stock) plan.unchanged += 1;
    else plan.changes.push({ listing, releaseId: item.id, from: listing.stock, to });
  }
  const listed = new Set(matched.flatMap(({ result }) => ('item' in result ? [result.item] : result.hits)).map(i => i.id));
  plan.notListed = catalogue.filter(i => i.available > 0 && !listed.has(i.id));
  return plan;
}

export interface OrderPlan {
  orders: number;
  /** Units that would come off the shop's stock, per release. */
  take: Array<{ releaseId: string; title: string; qty: number }>;
  /** Order lines that cannot be booked: the SKU has no single match. */
  unmatched: Array<{ orderId: string; title: string; sellerSku: string | null; qty: number }>;
}

/** Not a sale yet, or no longer one. */
const NOT_SOLD = new Set(['UNPAID', 'CANCELLED']);

export function planOrders(catalogue: CatalogueItem[], orders: ChannelOrder[]): OrderPlan {
  const match = skuMatcher(catalogue);
  const sold = orders.filter(o => !NOT_SOLD.has(o.status));
  const take = new Map<string, OrderPlan['take'][number]>();
  const unmatched: OrderPlan['unmatched'] = [];
  for (const order of sold) {
    for (const line of order.lines) {
      const result = match(line.sellerSku);
      if (!('item' in result)) { unmatched.push({ orderId: order.id, ...line }); continue; }
      const { id, title } = result.item;
      take.set(id, { releaseId: id, title, qty: (take.get(id)?.qty ?? 0) + line.qty });
    }
  }
  return { orders: sold.length, take: [...take.values()], unmatched };
}

/**
 * An increase on a release that just sold here may only mean the order is not yet
 * booked in the back-office: pushing it would offer a sold unit again.
 */
export function needsOrderCheck(change: StockChange, orders: OrderPlan): boolean {
  return change.to > change.from && orders.take.some(t => t.releaseId === change.releaseId);
}
