export const SYNC_ENTITIES = [
  'outlets',
  'suppliers',
  'customers',
  'paymentMethods',
  'products',
  'inventory',
  'invoices',
  'bills',
] as const;
export type SyncEntity = (typeof SYNC_ENTITIES)[number];
