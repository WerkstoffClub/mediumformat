import { needsOrderCheck, planOrders, planStock, type CatalogueItem } from './channel-plan';
import type { ChannelListing } from './channel.types';

const item = (over: Partial<CatalogueItem> & { id: string }): CatalogueItem =>
  ({ sku: over.id.toUpperCase(), barcode: null, title: over.id, available: 1, preorder: false, ...over });
const listing = (sellerSku: string | null, stock: number, skuId = `s-${sellerSku}`): ChannelListing =>
  ({ productId: 'p', skuId, sellerSku, title: String(sellerSku), stock });

describe('planStock', () => {
  test('changes only listings whose stock differs', () => {
    const plan = planStock([item({ id: 'a', available: 3 }), item({ id: 'b', available: 1 })], [listing('A', 5), listing('B', 1)]);
    expect(plan.changes).toEqual([expect.objectContaining({ releaseId: 'a', from: 5, to: 3 })]);
    expect(plan.unchanged).toBe(1);
  });

  test('closes a listing that sold out in the shop', () => {
    const plan = planStock([item({ id: 'a', available: 0 })], [listing('A', 1)]);
    expect(plan.changes[0].to).toBe(0);
  });

  test('never sends a negative stock', () => {
    const plan = planStock([item({ id: 'a', available: -2 })], [listing('A', 1)]);
    expect(plan.changes[0].to).toBe(0);
  });

  test('matches SKUs regardless of case and spaces, and falls back to the barcode', () => {
    const plan = planStock([item({ id: 'a' }), item({ id: 'b', sku: 'X', barcode: '899123' })], [listing(' a ', 1), listing('899123', 1)]);
    expect(plan.problems).toEqual([]);
    expect(plan.unchanged).toBe(2);
  });

  test('leaves listings it cannot place alone and says why', () => {
    const plan = planStock(
      [item({ id: 'a', sku: 'SAME' }), item({ id: 'b', sku: 'same' }), item({ id: 'c', available: 0, preorder: true })],
      [listing(null, 1), listing('GONE', 1), listing('SAME', 1), listing('C', 9)],
    );
    expect(plan.problems.map(p => p.reason)).toEqual(['NO_SKU', 'NOT_FOUND', 'AMBIGUOUS', 'PREORDER']);
    expect(plan.changes).toEqual([]);
    expect(plan.notListed).toEqual([]);
  });

  test('flags every listing of a release that is listed twice', () => {
    const plan = planStock([item({ id: 'a', available: 1 })], [listing('A', 1, 's1'), listing('A', 1, 's2')]);
    expect(plan.problems.map(p => p.reason)).toEqual(['DUPLICATE', 'DUPLICATE']);
    expect(plan.notListed).toEqual([]);
  });

  test('lists what is in stock but not on the channel', () => {
    const plan = planStock([item({ id: 'a' }), item({ id: 'b', available: 0 })], []);
    expect(plan.notListed.map(i => i.id)).toEqual(['a']);
  });
});

describe('planOrders', () => {
  const order = (id: string, status: string, sellerSku: string, qty: number) =>
    ({ id, status, createdAt: new Date(0), lines: [{ sellerSku, title: sellerSku, qty }] });

  test('adds units per release and skips unpaid and cancelled orders', () => {
    const plan = planOrders([item({ id: 'a' })], [
      order('1', 'READY_TO_SHIP', 'A', 1), order('2', 'COMPLETED', 'a', 2),
      order('3', 'UNPAID', 'A', 5), order('4', 'CANCELLED', 'A', 5),
    ]);
    expect(plan).toEqual({ orders: 2, take: [{ releaseId: 'a', title: 'a', qty: 3 }], unmatched: [] });
  });

  test('reports lines without a match', () => {
    const plan = planOrders([item({ id: 'a' })], [order('1', 'SHIPPED', 'GONE', 1)]);
    expect(plan.unmatched).toEqual([{ orderId: '1', title: 'GONE', sellerSku: 'GONE', qty: 1 }]);
  });
});

describe('needsOrderCheck', () => {
  test('flags only increases on a release that just sold on the channel', () => {
    const items = [item({ id: 'a', available: 1 }), item({ id: 'b', available: 1 }), item({ id: 'c', available: 0 })];
    const { changes } = planStock(items, [listing('A', 0), listing('B', 0), listing('C', 1)]);
    const sale = (sku: string) => ({ id: sku, status: 'SHIPPED', createdAt: new Date(0), lines: [{ sellerSku: sku, title: sku, qty: 1 }] });
    const orders = planOrders(items, [sale('A'), sale('C')]);
    expect(changes.filter(c => needsOrderCheck(c, orders)).map(c => c.releaseId)).toEqual(['a']);
  });
});
