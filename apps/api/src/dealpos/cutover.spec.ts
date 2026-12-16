import { activeEntities, dealposCutover } from './cutover';
import { DealposSyncService, SYNC_ENTITIES } from './dealpos-sync.service';

const at = (iso: string) => new Date(iso);

describe('DealPOS cutover', () => {
  afterEach(() => { delete process.env.DEALPOS_CUTOVER_AT; });

  test('defaults to midnight WIB on 1 February 2027', () => {
    expect(dealposCutover().toISOString()).toBe('2027-01-31T17:00:00.000Z');
  });

  test('an env date moves it, and a broken one is refused', () => {
    process.env.DEALPOS_CUTOVER_AT = '2027-03-01T00:00:00+07:00';
    expect(dealposCutover().toISOString()).toBe('2027-02-28T17:00:00.000Z');
    process.env.DEALPOS_CUTOVER_AT = 'soon';
    expect(() => dealposCutover()).toThrow(/DEALPOS_CUTOVER_AT/);
  });

  test('everything syncs before, only invoices for two weeks after, then nothing', () => {
    expect(activeEntities(at('2027-01-31T23:59:59+07:00'))).toEqual([...SYNC_ENTITIES]);
    expect(activeEntities(at('2027-02-01T00:00:00+07:00'))).toEqual(['invoices']);
    expect(activeEntities(at('2027-02-14T23:59:59+07:00'))).toEqual(['invoices']);
    expect(activeEntities(at('2027-02-15T00:00:00+07:00'))).toEqual([]);
  });

  test('after the cutover a sync never reaches the stock endpoints', async () => {
    process.env.DEALPOS_CUTOVER_AT = '2020-01-01T00:00:00+07:00';
    const client = { isConfigured: true, paginate: jest.fn(), get: jest.fn(), post: jest.fn() };
    const svc = new DealposSyncService({} as never, client as never);
    await expect(svc.syncAll()).resolves.toEqual([]);
    await expect(svc.syncAll('inventory')).resolves.toEqual([]);
    expect(client.paginate).not.toHaveBeenCalled();
    expect(client.post).not.toHaveBeenCalled();
  });
});
