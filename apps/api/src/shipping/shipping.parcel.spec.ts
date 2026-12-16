import { packagingG, parcelFor, parseWeightTable } from './shipping.parcel';

describe('parseWeightTable', () => {
  it('reads grams per format from JSON', () => {
    expect(parseWeightTable('{"LP":300,"CD":120}')).toEqual({ LP: 300, CD: 120 });
  });

  it('is empty when nothing is configured', () => {
    expect(parseWeightTable(undefined)).toEqual({});
    expect(parseWeightTable('')).toEqual({});
  });

  it('is empty for text that is not JSON', () => {
    expect(parseWeightTable('LP=300')).toEqual({});
  });

  it('keeps only whole positive gram values for known formats', () => {
    expect(parseWeightTable('{"LP":300,"CD":0,"CASSETTE":-5,"MERCH":"heavy","VHS":90,"SEVEN_INCH":55.5}')).toEqual({ LP: 300 });
  });
});

describe('parcelFor', () => {
  const lp = { format: 'LP', qty: 1, priceIdr: 485_000, weightG: null };
  const cd = { format: 'CD', qty: 2, priceIdr: 195_000, weightG: null };
  const table = { LP: 300, CD: 120 };

  it('adds up weight and value across lines using the per-format table', () => {
    expect(parcelFor([lp, cd], table, 0)).toEqual({ ok: true, parcel: { weightG: 300 + 2 * 120, valueIdr: 485_000 + 2 * 195_000 } });
  });

  it('adds the packaging buffer once per parcel, not per line', () => {
    const r = parcelFor([lp, cd], table, 150);
    expect(r).toEqual({ ok: true, parcel: { weightG: 300 + 240 + 150, valueIdr: 485_000 + 390_000 } });
  });

  it('prefers the weight set on the release over the format table', () => {
    const r = parcelFor([{ ...lp, weightG: 450 }], table, 0);
    expect(r).toEqual({ ok: true, parcel: { weightG: 450, valueIdr: 485_000 } });
  });

  it('refuses to guess a weight: names the formats that have none', () => {
    const tape = { format: 'CASSETTE', qty: 1, priceIdr: 120_000, weightG: null };
    expect(parcelFor([lp, tape], table, 0)).toEqual({ ok: false, missingFormats: ['CASSETTE'] });
  });

  it('lists a missing format once even when several lines use it', () => {
    const tape = { format: 'CASSETTE', qty: 1, priceIdr: 120_000, weightG: null };
    expect(parcelFor([tape, { ...tape, qty: 3 }], {}, 0)).toEqual({ ok: false, missingFormats: ['CASSETTE'] });
  });
});

describe('packagingG', () => {
  it('is 0 unless configured: no invented buffer', () => {
    expect(packagingG({})).toBe(0);
  });
  it('reads SHIPPING_PACKAGING_G', () => {
    expect(packagingG({ SHIPPING_PACKAGING_G: '150' })).toBe(150);
  });
  it('ignores junk and negatives', () => {
    expect(packagingG({ SHIPPING_PACKAGING_G: 'a lot' })).toBe(0);
    expect(packagingG({ SHIPPING_PACKAGING_G: '-20' })).toBe(0);
  });
});
