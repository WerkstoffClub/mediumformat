import type { ShippingParcel } from './shipping.types';

/** Weights come from config, never from a guess in code: a missing weight stops the quote. */

const FORMATS = ['LP', 'TWO_LP', 'THREE_LP', 'TWELVE_INCH', 'SEVEN_INCH', 'CD', 'TWO_CD', 'CASSETTE', 'MERCH'];

export type WeightTable = Partial<Record<string, number>>;

/** `SHIPPING_WEIGHT_G`, e.g. `{"LP":300,"CD":120}`: packed grams per unit of each record format. Bad entries are dropped. */
export function parseWeightTable(raw: string | undefined): WeightTable {
  if (!raw?.trim()) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const table: WeightTable = {};
  for (const [format, grams] of Object.entries(parsed)) {
    if (FORMATS.includes(format) && typeof grams === 'number' && Number.isInteger(grams) && grams > 0) table[format] = grams;
  }
  return table;
}

export interface ParcelLine {
  format: string;
  qty: number;
  priceIdr: number;
  /** Weight of one unit set on the release itself; wins over the format table. */
  weightG: number | null;
}

export type ParcelResult =
  | { ok: true; parcel: ShippingParcel }
  | { ok: false; missingFormats: string[] };

/** One parcel for the whole order. `packagingG` is added once on top of the items. */
export function parcelFor(lines: ParcelLine[], table: WeightTable, packagingG: number): ParcelResult {
  const missing: string[] = [];
  let weightG = packagingG;
  let valueIdr = 0;
  for (const l of lines) {
    const unit = l.weightG ?? table[l.format];
    if (unit === undefined) {
      if (!missing.includes(l.format)) missing.push(l.format);
      continue;
    }
    weightG += unit * l.qty;
    valueIdr += l.priceIdr * l.qty;
  }
  if (missing.length) return { ok: false, missingFormats: missing };
  return { ok: true, parcel: { weightG, valueIdr } };
}

/** `SHIPPING_PACKAGING_G`: grams of box and filler added once per parcel. Not set = 0. */
export function packagingG(env: Record<string, string | undefined>): number {
  const n = Number(env.SHIPPING_PACKAGING_G?.trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
}
