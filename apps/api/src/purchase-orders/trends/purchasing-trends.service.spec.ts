import { aggregateChart, DoubledeerClient } from './doubledeer.client';
import {
  artistKey, parseSuggestions, PurchasingTrendsService, stockStatus,
} from './purchasing-trends.service';

/** Fake dd-db PostgREST: answers the four queries DoubledeerClient makes and records each request. */
function ddFetch(seen: Array<{ url: string; headers: Record<string, string> }>) {
  return jest.fn(async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    seen.push({ url: u.pathname + u.search, headers: init?.headers as Record<string, string> });
    const sel = u.searchParams.get('select');
    let body: unknown = [];
    if (u.pathname.endsWith('/chart_entries') && sel === 'chart_date') body = [{ chart_date: '2026-12-16' }];
    else if (u.pathname.endsWith('/trends_data') && sel === 'date_recorded') body = [{ date_recorded: '2026-12-16' }];
    else if (u.pathname.endsWith('/chart_entries')) {
      body = [
        { artist_name: 'Hindia', track_name: 'Cincin', chart_position: 1, previous_position: 3, streams_today: 500, streams: null },
        { artist_name: 'Sal Priadi', track_name: 'Gala Bunga Matahari', chart_position: 2, previous_position: 2, streams_today: 400, streams: null },
        { artist_name: 'Beatles', track_name: 'Here Comes The Sun', chart_position: 5, previous_position: null, streams_today: 90, streams: null },
        { artist_name: 'Hindia, Rara Sekar', track_name: 'Kita Ke Sana', chart_position: 7, previous_position: null, streams_today: 200, streams: null },
      ];
    } else if (u.pathname.endsWith('/trends_data')) {
      body = [
        { keyword: 'Hindia', artist_name: 'Hindia', data_type: 'artist_interest', metric_value: 88 },
        { keyword: 'konser', artist_name: null, data_type: 'music_demand', metric_value: 61 },
      ];
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
}

const CATALOG = [
  { id: 'r1', artist: 'Hindia', title: 'Menari Dengan Bayangan', format: 'LP', stock: 1, lowStockThreshold: 2 },
  { id: 'r2', artist: 'The Beatles', title: 'Abbey Road', format: 'LP', stock: 6, lowStockThreshold: 2 },
  { id: 'r3', artist: 'Somebody Else', title: 'Unrelated', format: 'CD', stock: 9, lowStockThreshold: 2 },
];

function makeService(fetchImpl: typeof fetch) {
  const prisma = { release: { findMany: jest.fn(async () => CATALOG) } };
  const svc = new PurchasingTrendsService(prisma as never);
  (svc as unknown as { dd: DoubledeerClient }).dd = new DoubledeerClient(fetchImpl);
  return { svc, prisma };
}

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
  jest.restoreAllMocks();
});

describe('helpers', () => {
  it('artistKey ignores case, accents, a leading "The" and Discogs suffixes', () => {
    expect(artistKey('The Beatles')).toBe(artistKey('Beatles'));
    expect(artistKey('Björk (2)')).toBe('bjork');
    expect(artistKey('Sal Priadi')).toBe('sal priadi');
  });

  it('stockStatus uses each release threshold', () => {
    expect(stockStatus([])).toBe('not_carried');
    expect(stockStatus([{ stock: 0, lowStockThreshold: 2 }])).toBe('out');
    expect(stockStatus([{ stock: 2, lowStockThreshold: 2 }])).toBe('low');
    expect(stockStatus([{ stock: 3, lowStockThreshold: 2 }])).toBe('in_stock');
    expect(stockStatus([{ stock: 9, lowStockThreshold: 2 }, { stock: 0, lowStockThreshold: 1 }])).toBe('low');
  });

  it('aggregateChart groups by primary artist and keeps the best position', () => {
    const [a] = aggregateChart([
      { artist_name: 'A feat. B', track_name: 't2', chart_position: 9, previous_position: 4, streams_today: 1, streams: null },
      { artist_name: 'A', track_name: 't1', chart_position: 4, previous_position: 9, streams_today: 2, streams: null },
    ]);
    expect(a).toMatchObject({ artist: 'A', bestPosition: 4, previousPosition: 9, tracks: 2, topTrack: 't1', streams: 3 });
  });

  it('parseSuggestions clamps qty, drops empty lines and unknown release ids', () => {
    const text = 'Sure:\n{"lines":[' +
      '{"description":"Hindia — Menari Dengan Bayangan (LP)","qty":30,"releaseId":"r1","reason":"#1, low"},' +
      '{"description":"Sal Priadi — Markers and Such (LP)","qty":0,"releaseId":"made-up","reason":"not carried"},' +
      '{"description":"","qty":1}]}';
    expect(parseSuggestions(text, new Set(['r1']))).toEqual([
      { description: 'Hindia — Menari Dengan Bayangan (LP)', qtyOrdered: 20, releaseId: 'r1', reason: '#1, low' },
      { description: 'Sal Priadi — Markers and Such (LP)', qtyOrdered: 1, releaseId: null, reason: 'not carried' },
    ]);
    expect(parseSuggestions('no json here', new Set())).toEqual([]);
  });
});

describe('PurchasingTrendsService.getTrends', () => {
  it('says how to connect when the env is missing', async () => {
    delete process.env.DOUBLEDEER_API_URL;
    const { svc } = makeService(jest.fn() as never);
    await expect(svc.getTrends()).resolves.toEqual({
      ok: false,
      reason: 'Not connected: set DOUBLEDEER_API_URL and DOUBLEDEER_READ_KEY in api.env.',
    });
  });

  it('reports an unreachable dd-db instead of throwing', async () => {
    process.env.DOUBLEDEER_API_URL = 'http://dd-db-proxy-1:8000';
    process.env.DOUBLEDEER_READ_KEY = 'k';
    const { svc } = makeService(jest.fn(async () => { throw new Error('ECONNREFUSED'); }) as never);
    const res = await svc.getTrends();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('ECONNREFUSED');
  });

  it('matches trending artists to our stock', async () => {
    process.env.DOUBLEDEER_API_URL = 'http://dd-db-proxy-1:8000/';
    process.env.DOUBLEDEER_READ_KEY = 'read-key';
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const { svc } = makeService(ddFetch(seen) as never);
    const res = await svc.getTrends();
    if (!res.ok) throw new Error(res.reason);

    expect(res.chartDate).toBe('2026-12-16');
    expect(res.demand).toEqual([{ keyword: 'konser', interest: 61 }]);
    const by = Object.fromEntries(res.rows.map(r => [r.artist, r]));
    expect(by.Hindia).toMatchObject({ status: 'low', stock: 1, searchInterest: 88, tracks: 2, bestPosition: 1 });
    expect(by.Hindia.releases).toEqual([{ id: 'r1', title: 'Menari Dengan Bayangan', format: 'LP', stock: 1 }]);
    expect(by['Sal Priadi']).toMatchObject({ status: 'not_carried', stock: 0, releases: [] });
    expect(by.Beatles).toMatchObject({ status: 'in_stock', stock: 6 });

    expect(seen.every(s => s.url.startsWith('/rest/v1/'))).toBe(true);
    expect(seen.every(s => s.headers.apikey === 'read-key' && s.headers.Authorization === 'Bearer read-key')).toBe(true);
    expect(seen.some(s => s.url.includes('chart_date=eq.2026-12-16') && s.url.includes('country_code=eq.id'))).toBe(true);
  });

  it('caches a successful snapshot', async () => {
    process.env.DOUBLEDEER_API_URL = 'http://dd';
    process.env.DOUBLEDEER_READ_KEY = 'k';
    const fetchMock = ddFetch([]);
    const { svc } = makeService(fetchMock as never);
    await svc.getTrends();
    await svc.getTrends();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('PurchasingTrendsService.suggest', () => {
  it('needs an OpenRouter key', async () => {
    delete process.env.OPENROUTER_API_KEY;
    const { svc } = makeService(jest.fn() as never);
    await expect(svc.suggest()).rejects.toThrow('OPENROUTER_API_KEY is not configured');
  });

  it('sends trends + stock to the model and returns validated lines', async () => {
    process.env.DOUBLEDEER_API_URL = 'http://dd';
    process.env.DOUBLEDEER_READ_KEY = 'k';
    process.env.OPENROUTER_API_KEY = 'or-key';
    const { svc } = makeService(ddFetch([]) as never);
    const reply = { lines: [{ description: 'Hindia — Menari Dengan Bayangan (LP)', qty: 3, releaseId: 'r1', reason: 'low' }] };
    const llm = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 }),
    );

    const res = await svc.suggest();
    expect(res.suggestions).toEqual([
      { description: 'Hindia — Menari Dengan Bayangan (LP)', qtyOrdered: 3, releaseId: 'r1', reason: 'low' },
    ]);
    const body = JSON.parse(String((llm.mock.calls[0][1] as RequestInit).body));
    const prompt = body.messages[1].content as string;
    expect(prompt).toContain('#1 Hindia');
    expect(prompt).toContain('[r1] "Menari Dengan Bayangan" LP stock 1');
    expect(prompt).toContain('Sal Priadi');
  });
});
