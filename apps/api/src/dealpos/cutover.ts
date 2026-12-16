import { SYNC_ENTITIES, type SyncEntity } from './sync-entities';

/** Last DealPOS sale is 31 December 2026; from this moment stock, prices and
 *  customers belong to the back-office. */
const DEFAULT_CUTOVER = '2027-01-01T00:00:00+07:00';
/** Invoices rung up in the last hours before the cutover still arrive for this long. */
const INVOICE_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

export function dealposCutover(): Date {
  const raw = process.env.DEALPOS_CUTOVER_AT || DEFAULT_CUTOVER;
  const d = new Date(raw);
  // Guessing here could let a sync overwrite live stock, so refuse to run instead.
  if (Number.isNaN(d.getTime())) throw new Error(`DEALPOS_CUTOVER_AT is not a date: "${raw}"`);
  return d;
}

export const isAfterCutover = (now = new Date()) => now >= dealposCutover();

/** What may still be pulled from DealPOS at `now`. */
export function activeEntities(now = new Date()): SyncEntity[] {
  const cutover = dealposCutover();
  if (now < cutover) return [...SYNC_ENTITIES];
  return now.getTime() < cutover.getTime() + INVOICE_GRACE_MS ? ['invoices'] : [];
}
