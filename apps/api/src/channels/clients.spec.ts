import { createHmac } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChannelTokens } from './channel-tokens';
import { listingsFromCsv } from './listings-csv';
import { ShopeeClient } from './shopee.client';
import { signTikTok, TokopediaClient } from './tokopedia.client';

const HOUR = 3600_000;
const NOW = new Date('2026-12-31T00:00:00Z');
const unix = (d: Date) => Math.floor(d.getTime() / 1000);
let dir: string;
let file: string;
let tokens: ChannelTokens;
const env = process.env;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channels-'));
  file = path.join(dir, 'tokens.json');
  tokens = new ChannelTokens(file);
  process.env = {
    ...env, TIKTOK_SHOP_APP_KEY: 'key', TIKTOK_SHOP_APP_SECRET: 'topsecret',
    SHOPEE_PARTNER_ID: '100', SHOPEE_PARTNER_KEY: 'topsecret',
  };
});
afterEach(() => {
  jest.useRealTimers();
  process.env = env;
  fs.rmSync(dir, { recursive: true, force: true });
});

const hmac = (text: string) => createHmac('sha256', 'topsecret').update(text).digest('hex');
const connect = (channel: 'SHOPEE' | 'TOKOPEDIA', expiresAt = NOW.getTime() + HOUR) =>
  tokens.save(channel, { accessToken: 'oldaccess', refreshToken: 'oldrefresh', expiresAt, shopId: 7 });

interface Call { path: string; query: URLSearchParams; body: string; token: string | null }

/** Answers by path, checking each signature the way the marketplace would. */
function server(routes: Record<string, (call: Call) => unknown>) {
  const calls: Call[] = [];
  const fetchFn = (async (input: URL, init?: RequestInit) => {
    const url = new URL(input);
    const call = { path: url.pathname, query: url.searchParams, body: String(init?.body ?? ''), token: new Headers(init?.headers).get('x-tts-access-token') };
    calls.push(call);
    expect(call.query.get('sign') ?? undefined).toBe(expectedSign(url, call));
    const body = routes[call.path]?.(call);
    return new Response(JSON.stringify(body ?? { error: 'no_route' }), { status: body ? 200 : 404 });
  }) as typeof fetch;
  return { fetchFn, calls };
}

function expectedSign(url: URL, { path: p, query, body }: Call): string | undefined {
  if (url.host === 'auth.tiktok-shops.com') return undefined;
  if (url.host === 'partner.shopeemobile.com') {
    const shop = p.startsWith('/api/v2/auth/') ? '' : `${query.get('access_token')}${query.get('shop_id')}`;
    return hmac(`100${p}${query.get('timestamp')}${shop}`);
  }
  const params = [...query].filter(([k]) => k !== 'sign').sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => k + v).join('');
  return hmac(`topsecret${p}${params}${body}topsecret`);
}

test('signTikTok reproduces the example in the TikTok Shop documentation', () => {
  expect(signTikTok('e59af819cc', '/authorization/202309/shops', { timestamp: '1623812664', app_key: '29a39d' }))
    .toBe('b596b73e0cc6de07ac26f036364178ab16b0a907af13d43f0a0cd2345f582dc8');
});

describe('ChannelTokens', () => {
  test('keeps tokens in a file only the owner can read', () => {
    connect('SHOPEE');
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  test('does not quote a damaged file in the error', async () => {
    fs.writeFileSync(file, 'topsecret-token');
    await expect(tokens.current('SHOPEE', jest.fn())).rejects.toThrow(/^(?!.*topsecret).*cannot be read/);
  });
});

describe('failed requests', () => {
  test.each([
    ['HTTP error', async () => new Response('{"message":"server down"}', { status: 500 })],
    ['network error', async () => { throw new Error('socket hang up'); }],
  ])('%s: gives up after three retries without printing keys or tokens', async (_name, reply) => {
    connect('SHOPEE');
    const fetchFn = jest.fn(reply);
    const failure = new ShopeeClient(tokens, fetchFn as unknown as typeof fetch).listings().then(() => new Error('no failure'), (e: Error) => e);
    await jest.advanceTimersByTimeAsync(10_000);
    const err = await failure;
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(err.message).toMatch(/server down|socket hang up/);
    expect(err.message).not.toMatch(/topsecret|oldaccess|sign=|https?:/);
  });
});

describe('TokopediaClient', () => {
  const shops = () => ({ code: 0, data: { shops: [{ cipher: 'C' }] } });

  test('reads every page, adds up warehouses and keeps products live on either platform', async () => {
    connect('TOKOPEDIA');
    const sku = (id: string) => [{ id, seller_sku: id, inventory: [{ warehouse_id: 'w', quantity: 1 }] }];
    const { fetchFn, calls } = server({
      '/authorization/202309/shops': shops,
      '/product/202309/products/search': ({ query }) => ({
        code: 0,
        data: query.get('page_token')
          ? { products: [
            { id: '2', title: 'B', skus: sku('20'), integrated_platform_statuses: [{ platform: 'TOKOPEDIA', status: 'ACTIVATE' }] },
            { id: '3', title: 'C', skus: sku('30'), status: 'DRAFT' },
          ] }
          : { next_page_token: 'n', products: [{ id: '1', title: 'A', status: 'ACTIVATE', skus: [{ id: '10', seller_sku: '', inventory: [{ warehouse_id: 'w1', quantity: 2 }, { warehouse_id: 'w2', quantity: 1 }] }] }] },
      }),
    });
    expect(await new TokopediaClient(tokens, fetchFn).listings()).toEqual([
      { productId: '1', skuId: '10', sellerSku: null, title: 'A', stock: 3 },
      { productId: '2', skuId: '20', sellerSku: '20', title: 'B', stock: 1 },
    ]);
    expect(calls.every(c => c.token === 'oldaccess')).toBe(true);
    expect(calls[1].query.get('shop_cipher')).toBe('C');
  });

  test('asks for orders in seconds, counts one unit per line and leaves cancelled lines out', async () => {
    connect('TOKOPEDIA');
    const since = new Date(NOW.getTime() - HOUR);
    const { fetchFn, calls } = server({
      '/authorization/202309/shops': shops,
      '/order/202309/orders/search': () => ({ code: 0, data: { orders: [{ id: 'O', status: 'IN_TRANSIT', create_time: unix(since), line_items: [
        { seller_sku: 'LP1', product_name: 'LP' }, { seller_sku: 'LP1', product_name: 'LP', display_status: 'CANCELLED' },
      ] }] } }),
    });
    expect(await new TokopediaClient(tokens, fetchFn).orders(since, NOW)).toEqual([
      { id: 'O', status: 'IN_TRANSIT', createdAt: since, lines: [{ sellerSku: 'LP1', title: 'LP', qty: 1 }] },
    ]);
    expect(JSON.parse(calls[1].body)).toEqual({ create_time_ge: unix(since), create_time_lt: unix(NOW) });
  });

  test('refreshes an expiring token once and keeps the new one', async () => {
    connect('TOKOPEDIA', NOW.getTime());
    const { fetchFn, calls } = server({
      '/api/v2/token/refresh': ({ query }) => query.get('refresh_token') === 'oldrefresh' && query.get('grant_type') === 'refresh_token'
        && ({ code: 0, data: { access_token: 'newaccess', refresh_token: 'newrefresh', access_token_expire_in: unix(NOW) + 3600 } }),
      '/authorization/202309/shops': shops,
      '/product/202309/products/search': () => ({ code: 0, data: {} }),
    });
    await new TokopediaClient(tokens, fetchFn).listings();
    expect(calls.map(c => c.token)).toEqual([null, 'newaccess', 'newaccess']);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).TOKOPEDIA)
      .toEqual({ accessToken: 'newaccess', refreshToken: 'newrefresh', expiresAt: NOW.getTime() + HOUR });
  });

  test('stops when more than one shop is authorised', async () => {
    connect('TOKOPEDIA');
    const { fetchFn } = server({ '/authorization/202309/shops': () => ({ code: 0, data: { shops: [{ cipher: 'A' }, { cipher: 'B' }] } }) });
    await expect(new TokopediaClient(tokens, fetchFn).listings()).rejects.toThrow('found 2');
  });

  test('reports a refused code', async () => {
    const { fetchFn } = server({ '/api/v2/token/get': () => ({ code: 36004004, message: 'invalid code' }) });
    await expect(new TokopediaClient(tokens, fetchFn).connect('abc')).rejects.toThrow('invalid code');
  });
});

describe('ShopeeClient', () => {
  const ok = (response: unknown) => ({ error: '', response });
  const stock = (n: number) => ({ seller_stock: [{ stock: n }] });

  test('reads every page, items with variations, and falls back to the SKU of the item', async () => {
    connect('SHOPEE');
    const { fetchFn } = server({
      '/api/v2/product/get_item_list': ({ query }) => ok(query.get('offset') === '0'
        ? { item: [{ item_id: 1 }], has_next_page: true, next_offset: 1 }
        : { item: [{ item_id: 2 }], has_next_page: false }),
      '/api/v2/product/get_item_base_info': ({ query }) => query.get('item_id_list') === '1,2' && ok({ item_list: [
        { item_id: 1, item_name: 'LP', item_sku: 'LP1', stock_info_v2: { ...stock(4), summary_info: { total_available_stock: 3 } } },
        { item_id: 2, item_name: 'Tee', item_sku: 'TEE', has_model: true },
      ] }),
      '/api/v2/product/get_model_list': () => ok({ model: [
        { model_id: 21, model_sku: 'TEE-M', stock_info_v2: stock(1) }, { model_id: 22, model_sku: '', stock_info_v2: stock(0) },
      ] }),
    });
    expect(await new ShopeeClient(tokens, fetchFn).listings()).toEqual([
      { productId: '1', skuId: '0', sellerSku: 'LP1', title: 'LP', stock: 4 },
      { productId: '2', skuId: '21', sellerSku: 'TEE-M', title: 'Tee', stock: 1 },
      { productId: '2', skuId: '22', sellerSku: 'TEE', title: 'Tee', stock: 0 },
    ]);
  });

  test.each([
    ['an item is missing from the details', [{ item_id: 1, item_name: 'LP', stock_info_v2: stock(1) }], 'returned 1 of 2 items'],
    ['an item has no stock', [{ item_id: 1, item_name: 'LP' }, { item_id: 2, item_name: 'LP' }], 'no stock for item 1'],
  ])('stops when %s', async (_name, item_list, message) => {
    connect('SHOPEE');
    const { fetchFn } = server({
      '/api/v2/product/get_item_list': () => ok({ item: [{ item_id: 1 }, { item_id: 2 }] }),
      '/api/v2/product/get_item_base_info': () => ok({ item_list }),
    });
    await expect(new ShopeeClient(tokens, fetchFn).listings()).rejects.toThrow(message);
  });

  test('splits a long period into windows, reads every page and counts an order once', async () => {
    connect('SHOPEE');
    const { fetchFn, calls } = server({
      '/api/v2/order/get_order_list': ({ query }) => ok(query.get('cursor')
        ? { order_list: [{ order_sn: 'Y' }], more: false }
        : { order_list: [{ order_sn: 'X' }], more: true, next_cursor: 'c' }),
      '/api/v2/order/get_order_detail': ({ query }) => query.get('order_sn_list') === 'X,Y' && ok({ order_list: [
        { order_sn: 'X', order_status: 'SHIPPED', create_time: 1, item_list: [{ item_name: 'LP', item_sku: 'LP1', model_sku: '', model_quantity_purchased: 3, cancelled_qty: 1 }] },
        { order_sn: 'Y', order_status: 'SHIPPED', create_time: 1, item_list: [{ item_name: 'LP', item_sku: 'LP1', model_quantity_purchased: 1, cancelled_qty: 1 }] },
      ] }),
    });
    const since = new Date(NOW.getTime() - 30 * 24 * HOUR);
    const orders = await new ShopeeClient(tokens, fetchFn).orders(since, NOW);
    const half = new Date(NOW.getTime() - 15 * 24 * HOUR);
    const windows = calls.filter(c => c.path.endsWith('get_order_list') && !c.query.get('cursor'))
      .map(c => [Number(c.query.get('time_from')), Number(c.query.get('time_to'))]);
    expect(windows).toEqual([[unix(since), unix(half)], [unix(half), unix(NOW)]]);
    expect(orders.map(o => o.lines)).toEqual([[{ sellerSku: 'LP1', title: 'LP', qty: 2 }], []]);
  });

  test('refreshes an expiring token and keeps the new one', async () => {
    connect('SHOPEE', NOW.getTime());
    const { fetchFn, calls } = server({
      '/api/v2/auth/access_token/get': ({ body }) => JSON.parse(body).refresh_token === 'oldrefresh' && JSON.parse(body).shop_id === 7
        && ({ error: '', access_token: 'newaccess', refresh_token: 'newrefresh', expire_in: 3600 }),
      '/api/v2/product/get_item_list': () => ok({ item: [] }),
    });
    await new ShopeeClient(tokens, fetchFn).listings();
    expect(calls[1].query.get('access_token')).toBe('newaccess');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')).SHOPEE;
    expect(saved).toMatchObject({ accessToken: 'newaccess', refreshToken: 'newrefresh', shopId: 7 });
    expect(Math.abs(saved.expiresAt - NOW.getTime() - HOUR)).toBeLessThan(60_000);
  });

  test('tries again when Shopee says it is busy, but not for other errors', async () => {
    connect('SHOPEE');
    let n = 0;
    const busy = server({ '/api/v2/product/get_item_list': () => (n++ === 0 ? { error: 'error_rate_limit' } : ok({ item: [] })) });
    expect(await new ShopeeClient(tokens, busy.fetchFn).listings()).toEqual([]);
    expect(busy.calls).toHaveLength(2);
    const refused = server({ '/api/v2/product/get_item_list': () => ({ error: 'error_auth', message: 'Invalid access_token' }) });
    await expect(new ShopeeClient(tokens, refused.fetchFn).listings()).rejects.toThrow('error_auth Invalid access_token');
    expect(refused.calls).toHaveLength(1);
  });
});

describe('listingsFromCsv', () => {
  const read = (csv: string) => listingsFromCsv(csv).map(l => [l.sellerSku, l.title, l.stock]);

  test('finds the header below notes, reads quotes and falls back to the parent SKU', () => {
    expect(read('Export, all shops\nNama Produk;SKU Induk;SKU;Stok\n"LP ""Blue""; 2nd";P1;;3\n\nTee;P2;TEE-M;0\n'))
      .toEqual([['P1', 'LP "Blue"; 2nd', 3], ['TEE-M', 'Tee', 0]]);
  });

  test('reads inch marks in titles', () => {
    expect(read('sku,title,stock\nA1,Foo 12" LP,3\nB1,Bar 7" single,2')).toEqual([['A1', 'Foo 12" LP', 3], ['B1', 'Bar 7" single', 2]]);
  });

  test('refuses what it cannot read instead of guessing', () => {
    expect(() => read('sku,stock\n\nA,1.5')).toThrow('row 3: "1.5" is not a whole stock number');
    expect(() => read('a,b\n1,2')).toThrow('No header row');
    expect(() => read('sku,title,stock\nA,"LP,1\nB,x,2')).toThrow('never closed');
  });
});
