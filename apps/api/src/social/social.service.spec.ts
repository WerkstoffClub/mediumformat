import { SocialService } from './social.service';

const rel = (id: string, o: Record<string, unknown> = {}) => ({
  id, artist: id, title: 'T', label: null, catNumber: null, year: null, format: 'LP', genre: null,
  condition: 'M', priceIdr: 100000, stock: 2, imageUrl: 'https://i/x.jpg', slug: `s-${id}`,
  channelListings: ['website', 'meta'], ...o,
});
const A = rel('A');
const B = rel('B', { imageUrl: null });
const C = rel('C', { channelListings: ['website', 'pos'] });
const D = rel('D', { stock: 0 });
const M = rel('M', { genre: 'Merch', format: 'MERCH' });
const settings = { id: 1, feedEnabled: true, waPhone: null, waTemplate: '', storefrontUrlBase: 'https://s.test' };

function setup() {
  const findMany = jest.fn(async ({ where }: any) =>
    where?.stock ? [A, B, C, M] : [A, B, C, D, M]);
  const prisma: any = {
    release: { findMany },
    socialSettings: { upsert: jest.fn(async () => settings) },
  };
  return { svc: new SocialService(prisma), findMany };
}

describe('SocialService curation', () => {
  beforeEach(() => { process.env.SOCIAL_FEED_TOKEN = 't'; });

  it('feedCsv exports only ticked + eligible releases', async () => {
    const { svc, findMany } = setup();
    const lines = (await svc.feedCsv('t')).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('product_type');
    expect(lines[1].split(',').pop()).toBe('Vinyl');
    expect(lines[1].startsWith('A,')).toBe(true);
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      channelListings: { array_contains: ['meta'] },
      stock: { gt: 0 },
    });
  });

  it('listings reports counts, reasons and warns only on ticked rows', async () => {
    const { svc } = setup();
    const r = await svc.listings();
    expect(r.exportedCount).toBe(1);
    expect(r.onMetaCount).toBe(4);
    expect(r.eligibleCount).toBe(2);
    const by = (id: string) => r.items.find(i => i.releaseId === id)!;
    expect(by('B').ineligibleReason).toBe('no photo');
    expect(by('M').ineligibleReason).toBe('no category');
    expect(by('C').warnings).toEqual([]);
  });
});

describe('SocialService.setMeta', () => {
  function setupMeta(rows: Array<{ id: string; channelListings: unknown }>) {
    const update = jest.fn(async () => ({}));
    const findMany = jest.fn(async () => rows);
    const tx = { release: { findMany, update } };
    const $transaction = jest.fn(async (fn: any) => fn(tx));
    const prisma: any = { $transaction, release: tx.release };
    return { svc: new SocialService(prisma), update, findMany, $transaction };
  }

  it('ticks a null-channel release from the defaults', async () => {
    const { svc, update, findMany, $transaction } = setupMeta([{ id: 'a', channelListings: null }]);
    expect(await svc.setMeta(['a'], true)).toEqual({ updated: 1, unknown: 0 });
    expect(update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { channelListings: ['website', 'pos', 'meta'] } });
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 30_000 });
    expect(findMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] } }, select: { id: true, channelListings: true } });
  });

  it('skips the write when already ticked', async () => {
    const { svc, update } = setupMeta([{ id: 'a', channelListings: ['pos', 'meta'] }]);
    expect(await svc.setMeta(['a'], true)).toEqual({ updated: 0, unknown: 0 });
    expect(update).not.toHaveBeenCalled();
  });

  it('unticks only meta, keeping order and other channels', async () => {
    const { svc, update } = setupMeta([{ id: 'a', channelListings: ['website', 'meta', 'shopee'] }]);
    expect(await svc.setMeta(['a'], false)).toEqual({ updated: 1, unknown: 0 });
    expect(update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { channelListings: ['website', 'shopee'] } });
  });

  it('skips unticking when meta is absent (including null channels)', async () => {
    const { svc, update } = setupMeta([
      { id: 'a', channelListings: null },
      { id: 'b', channelListings: ['website'] },
    ]);
    expect(await svc.setMeta(['a', 'b'], false)).toEqual({ updated: 0, unknown: 0 });
    expect(update).not.toHaveBeenCalled();
  });

  it('counts ids missing from the database as unknown', async () => {
    const { svc } = setupMeta([{ id: 'a', channelListings: ['website'] }]);
    expect(await svc.setMeta(['a', 'ghost'], true)).toEqual({ updated: 1, unknown: 1 });
  });
});
