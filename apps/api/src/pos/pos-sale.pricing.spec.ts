import { applyPriceOverrides, checkSoldAt, posSaleNumber, saleTotals } from './pos-sale.pricing';

describe('saleTotals', () => {
  it('adds no PPN: the total is the shelf price (KLN is non-PKP)', () => {
    expect(saleTotals(485_000, null)).toEqual({ subtotalIdr: 485_000, discountIdr: 0, taxIdr: 0, totalIdr: 485_000 });
    expect(saleTotals(10_000, null)).toEqual({ subtotalIdr: 10_000, discountIdr: 0, taxIdr: 0, totalIdr: 10_000 });
  });

  it('takes the discount off the subtotal, still with no PPN (fixed and percent)', () => {
    expect(saleTotals(500_000, { kind: 'FIXED_IDR', value: 50_000 })).toEqual({ subtotalIdr: 500_000, discountIdr: 50_000, taxIdr: 0, totalIdr: 450_000 });
    expect(saleTotals(500_000, { kind: 'PERCENT', value: 10 }).discountIdr).toBe(50_000);
  });

  it('caps discounts at the subtotal and percent at 100', () => {
    expect(saleTotals(100_000, { kind: 'FIXED_IDR', value: 250_000 }).totalIdr).toBe(0);
    expect(saleTotals(100_000, { kind: 'PERCENT', value: 150 }).discountIdr).toBe(100_000);
  });

  it('lets a validated voucher replace the manual discount', () => {
    expect(saleTotals(400_000, { kind: 'PERCENT', value: 50 }, 25_000).discountIdr).toBe(25_000);
  });
});

describe('posSaleNumber', () => {
  it('uses the WIB date and a POS prefix', () => {
    expect(posSaleNumber(new Date('2026-11-13T18:30:00Z'), () => 0)).toBe('POS-261114-AAAAA');
  });
});

describe('applyPriceOverrides', () => {
  const lines = [
    { id: 'a', priceIdr: 300_000, qty: 2 },
    { id: 'b', priceIdr: 150_000, qty: 1 },
  ];

  it('keeps shelf prices when no override is given', () => {
    const r = applyPriceOverrides(lines, [{ releaseId: 'a' }, { releaseId: 'b' }]);
    expect(r).toEqual({ lines, subtotalIdr: 750_000, overridden: false });
  });

  it('replaces the price of overridden lines and recomputes the subtotal', () => {
    const r = applyPriceOverrides(lines, [{ releaseId: 'a', unitPriceIdr: 250_000 }, { releaseId: 'b' }]);
    expect(r.lines[0].priceIdr).toBe(250_000);
    expect(r.lines[1].priceIdr).toBe(150_000);
    expect(r.subtotalIdr).toBe(650_000);
    expect(r.overridden).toBe(true);
  });

  it('allows a free item and never a negative price', () => {
    expect(applyPriceOverrides(lines, [{ releaseId: 'b', unitPriceIdr: 0 }]).subtotalIdr).toBe(600_000);
    expect(applyPriceOverrides(lines, [{ releaseId: 'b', unitPriceIdr: -5 }]).lines[1].priceIdr).toBe(0);
  });
});

describe('checkSoldAt', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  it('accepts a date in the past year', () => {
    expect(checkSoldAt(new Date('2026-12-01T10:00:00Z'), now)).toBeNull();
  });
  it('refuses the future and dates over a year back', () => {
    expect(checkSoldAt(new Date('2026-12-18T10:00:00Z'), now)).toMatch(/future/);
    expect(checkSoldAt(new Date('2025-11-01T10:00:00Z'), now)).toMatch(/year/);
  });
});
