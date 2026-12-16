import { createHmac } from 'crypto';
import { requestJson, requireEnv, type FetchFn } from './channel-http';
import type { ChannelToken, ChannelTokens } from './channel-tokens';
import type { ChannelListing, ChannelOrder, ChannelReader } from './channel.types';

const LIVE = { api: 'https://partner.shopeemobile.com', auth: 'https://open.shopee.com/auth' };
const SANDBOX = { api: 'https://openplatform.sandbox.test-stable.shopee.sg', auth: 'https://open.sandbox.test-stable.shopee.com/auth' };
const hosts = () => (process.env.SHOPEE_SANDBOX === 'true' ? SANDBOX : LIVE);

const PAGE_SIZE = 100;
/** Shopee's limit for item and order detail calls. */
const DETAIL_BATCH = 50;
/** Shopee refuses order windows longer than 15 days. */
const ORDER_WINDOW_MS = 15 * 24 * 3600_000;
/** Sent with HTTP 200 when Shopee wants the call repeated later. */
const BUSY = new Set(['error_rate_limit', 'error_system_busy']);

interface Reply<T> { error?: string; message?: string; response?: T }
interface TokenReply { error?: string; message?: string; access_token: string; refresh_token: string; expire_in: number }
interface StockInfo { summary_info?: { total_available_stock?: number }; seller_stock?: Array<{ stock?: number }> }
interface Item { item_id: number; item_name: string; item_sku?: string; has_model?: boolean; stock_info_v2?: StockInfo }
interface Model { model_id: number; model_sku?: string; stock_info_v2?: StockInfo }
interface Order {
  order_sn: string; order_status: string; create_time: number;
  item_list?: Array<{ item_name?: string; item_sku?: string; model_sku?: string; model_quantity_purchased?: number; cancelled_qty?: number }>;
}

export function signShopee(partnerKey: string, parts: Array<string | number>): string {
  return createHmac('sha256', partnerKey).update(parts.join('')).digest('hex');
}

export class ShopeeClient implements ChannelReader {
  constructor(private tokens: ChannelTokens, private fetchFn: FetchFn = fetch) {}

  authUrl(state: string): string {
    const url = new URL(hosts().auth);
    const query = {
      partner_id: requireEnv('SHOPEE_PARTNER_ID'), auth_type: 'seller',
      redirect_uri: requireEnv('SHOPEE_REDIRECT_URL'), response_type: 'code', state,
    };
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return url.toString();
  }

  async connect(code: string, shopId: number): Promise<void> {
    this.tokens.save('SHOPEE', await this.token('/api/v2/auth/token/get', { code }, shopId));
  }

  private async token(path: string, body: Record<string, unknown>, shopId: number): Promise<ChannelToken> {
    const label = `Shopee ${path}`;
    // No retry: codes and refresh tokens work once.
    const reply = await requestJson<TokenReply>(label, this.url(path, {}), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, partner_id: Number(requireEnv('SHOPEE_PARTNER_ID')), shop_id: shopId }),
    }, { fetchFn: this.fetchFn, retries: 0 });
    if (reply.error || !reply.access_token) throw new Error(`${label} failed: ${reply.error ?? ''} ${reply.message ?? ''}`.trim());
    return {
      accessToken: reply.access_token, refreshToken: reply.refresh_token,
      expiresAt: Date.now() + reply.expire_in * 1000, shopId,
    };
  }

  private url(path: string, query: Record<string, string | number>, shop?: { accessToken: string; shopId: number }): URL {
    const partnerId = requireEnv('SHOPEE_PARTNER_ID');
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = signShopee(requireEnv('SHOPEE_PARTNER_KEY'),
      [partnerId, path, timestamp, ...(shop ? [shop.accessToken, shop.shopId] : [])]);
    const url = new URL(`${hosts().api}${path}`);
    const all = { ...query, partner_id: partnerId, timestamp, sign, ...(shop ? { access_token: shop.accessToken, shop_id: shop.shopId } : {}) };
    for (const [k, v] of Object.entries(all)) url.searchParams.set(k, String(v));
    return url;
  }

  private async get<T>(path: string, query: Record<string, string | number>): Promise<T> {
    const { accessToken, shopId } = await this.tokens.current('SHOPEE', t =>
      this.token('/api/v2/auth/access_token/get', { refresh_token: t.refreshToken }, t.shopId!));
    const label = `Shopee ${path}`;
    const reply = await requestJson<Reply<T>>(label, this.url(path, query, { accessToken, shopId: shopId! }), {},
      { fetchFn: this.fetchFn, busy: r => BUSY.has(r.error ?? '') });
    if (reply.error || !reply.response) throw new Error(`${label} failed: ${reply.error ?? ''} ${reply.message ?? ''}`.trim());
    return reply.response;
  }

  async listings(): Promise<ChannelListing[]> {
    const ids: number[] = [];
    let offset = 0;
    for (;;) {
      const page = await this.get<{ item?: Array<{ item_id: number }>; has_next_page?: boolean; next_offset?: number }>(
        '/api/v2/product/get_item_list', { offset, page_size: PAGE_SIZE, item_status: 'NORMAL' });
      ids.push(...(page.item ?? []).map(i => i.item_id));
      if (!page.has_next_page) break;
      if (!page.next_offset || page.next_offset <= offset) throw new Error('Shopee item list did not move to the next page');
      offset = page.next_offset;
    }
    const out: ChannelListing[] = [];
    for (const batch of chunk(ids, DETAIL_BATCH)) {
      const { item_list = [] } = await this.get<{ item_list?: Item[] }>(
        '/api/v2/product/get_item_base_info', { item_id_list: batch.join(',') });
      assertComplete('items', item_list.length, batch.length);
      for (const item of item_list) out.push(...(await this.skus(item)));
    }
    return out;
  }

  private async skus(item: Item): Promise<ChannelListing[]> {
    const base = { productId: String(item.item_id), title: item.item_name };
    if (!item.has_model) {
      return [{ ...base, skuId: '0', sellerSku: skuOf(item.item_sku), stock: stockOf(item.item_id, item.stock_info_v2) }];
    }
    const { model = [] } = await this.get<{ model?: Model[] }>('/api/v2/product/get_model_list', { item_id: item.item_id });
    return model.map(m => ({
      ...base, skuId: String(m.model_id), sellerSku: skuOf(m.model_sku, item.item_sku),
      stock: stockOf(item.item_id, m.stock_info_v2),
    }));
  }

  async orders(since: Date, until: Date): Promise<ChannelOrder[]> {
    const ids = new Set<string>();
    for (let from = since.getTime(); from < until.getTime(); from += ORDER_WINDOW_MS) {
      const to = Math.min(until.getTime(), from + ORDER_WINDOW_MS);
      let cursor = '';
      for (;;) {
        const page = await this.get<{ order_list?: Array<{ order_sn: string }>; more?: boolean; next_cursor?: string }>(
          '/api/v2/order/get_order_list', {
            time_range_field: 'create_time', time_from: Math.floor(from / 1000), time_to: Math.floor(to / 1000), page_size: PAGE_SIZE, cursor,
          });
        for (const o of page.order_list ?? []) ids.add(o.order_sn);
        if (!page.more) break;
        if (!page.next_cursor || page.next_cursor === cursor) throw new Error('Shopee order list did not move to the next page');
        cursor = page.next_cursor;
      }
    }
    const out: ChannelOrder[] = [];
    for (const batch of chunk([...ids], DETAIL_BATCH)) {
      const { order_list = [] } = await this.get<{ order_list?: Order[] }>(
        '/api/v2/order/get_order_detail', { order_sn_list: batch.join(','), response_optional_fields: 'item_list' });
      assertComplete('orders', order_list.length, batch.length);
      out.push(...order_list.map(o => ({
        id: o.order_sn,
        status: o.order_status,
        createdAt: new Date(o.create_time * 1000),
        lines: (o.item_list ?? []).map(l => ({
          sellerSku: skuOf(l.model_sku, l.item_sku), title: l.item_name ?? '',
          qty: (l.model_quantity_purchased ?? 1) - (l.cancelled_qty ?? 0),
        })).filter(l => l.qty > 0),
      })));
    }
    return out;
  }
}

/** The stock the seller set; the summary also subtracts units reserved for promotions. */
function stockOf(itemId: number, info?: StockInfo): number {
  if (info?.seller_stock?.length) return info.seller_stock.reduce((n, s) => n + (s.stock ?? 0), 0);
  const available = info?.summary_info?.total_available_stock;
  if (available === undefined) throw new Error(`Shopee sent no stock for item ${itemId}`);
  return available;
}

/** A variation without its own SKU goes by the SKU of its item. */
const skuOf = (...skus: Array<string | undefined>) => skus.map(s => s?.trim()).find(Boolean) ?? null;

function assertComplete(what: string, got: number, asked: number): void {
  if (got !== asked) throw new Error(`Shopee returned ${got} of ${asked} ${what}`);
}

function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
}
