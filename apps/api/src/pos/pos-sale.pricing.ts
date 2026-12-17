/** Pure totals for a POS sale. Prices come from the DB, never the client. */

/**
 * Tax added to a POS sale. 0: mediumformat.info runs under KLN, a non-PKP company,
 * so no PPN is charged and shelf prices are final. Keep in step with TAX_RATE in
 * apps/backoffice/src/api/pos.ts (the register shows what this decides).
 */
export const POS_TAX_RATE = 0;

export type ManualDiscount = { kind: 'PERCENT' | 'FIXED_IDR'; value: number } | null | undefined;

export interface SaleTotals {
  subtotalIdr: number;
  discountIdr: number;
  taxIdr: number;
  totalIdr: number;
}

/**
 * A validated voucher wins over a manual discount (the register replaces the
 * discount with the voucher's amount). Any tax is charged on the discounted subtotal.
 */
export function saleTotals(subtotalIdr: number, discount: ManualDiscount, voucherDiscountIdr?: number | null): SaleTotals {
  let raw = 0;
  if (voucherDiscountIdr != null) raw = voucherDiscountIdr;
  else if (discount) {
    raw = discount.kind === 'PERCENT'
      ? Math.round(subtotalIdr * (Math.min(100, Math.max(0, discount.value)) / 100))
      : discount.value;
  }
  const discountIdr = Math.min(subtotalIdr, Math.max(0, Math.round(raw)));
  const taxable = subtotalIdr - discountIdr;
  const taxIdr = Math.round(taxable * POS_TAX_RATE);
  return { subtotalIdr, discountIdr, taxIdr, totalIdr: taxable + taxIdr };
}

/** POS-YYMMDD-XXXXX (WIB date) — distinct from web orders' MF- prefix. */
export function posSaleNumber(now: Date, rand: () => number = Math.random): string {
  const d = new Date(now.getTime() + 7 * 3600_000);
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, '');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 5; i++) tail += alphabet[Math.floor(rand() * alphabet.length)];
  return `POS-${ymd}-${tail}`;
}

/**
 * Admin price override: replace the shelf price on the lines that carry one.
 * Requested lines for the same release are merged by priceLines, so the last
 * override given for a release wins. Returns the lines and their new subtotal.
 */
export function applyPriceOverrides<L extends { id: string; priceIdr: number; qty: number }>(
  lines: L[],
  requested: Array<{ releaseId: string; unitPriceIdr?: number | null }>,
): { lines: L[]; subtotalIdr: number; overridden: boolean } {
  const price = new Map<string, number>();
  for (const r of requested) if (r.unitPriceIdr != null) price.set(r.releaseId, Math.max(0, Math.round(r.unitPriceIdr)));
  const out = lines.map(l => (price.has(l.id) ? { ...l, priceIdr: price.get(l.id)! } : l));
  return { lines: out, subtotalIdr: out.reduce((s, l) => s + l.priceIdr * l.qty, 0), overridden: price.size > 0 };
}

/** A back-dated sale must be in the past (a minute of clock skew allowed) and not absurdly old. */
export function checkSoldAt(soldAt: Date, now = new Date()): string | null {
  if (Number.isNaN(soldAt.getTime())) return 'The sale date is not a valid date.';
  if (soldAt.getTime() > now.getTime() + 60_000) return 'The sale date is in the future.';
  if (soldAt.getTime() < now.getTime() - 366 * 24 * 3600_000) return 'The sale date is more than a year ago.';
  return null;
}
