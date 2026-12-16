import { createHmac } from 'crypto';
import { requestJson, requireEnv, type FetchFn } from './channel-http';
import type { ChannelToken, ChannelTokens } from './channel-tokens';
import type { ChannelListing, ChannelOrder, ChannelReader } from './channel.types';

/** Tokopedia runs on the TikTok Shop Open API (version 202309). */
const API = 'https://open-api.tiktokglobalshop.com';
const AUTH = 'https://auth.tiktok-shops.com';
const AUTHORIZE = 'https://services.tiktokshop.com/open/authorize';
const PAGE_SIZE = '100';

interface Reply<T> { code: number; message?: string; data?: T }
interface TokenData { access_token: string; access_token_expire_in: number; refresh_token: string }
interface Sku { id: string; seller_sku?: string; inventory?: Array<{ warehouse_id: string; quantity: number }> }
interface Product {
  id: string; title: string; status?: string; skus?: Sku[];
  integrated_platform_statuses?: Array<{ platform?: string; status?: string }>;
}
interface Order {
  id: string; status: string; create_time: number;
  line_items?: Array<{ seller_sku?: string; product_name?: string; display_status?: string }>;
}

/** HMAC-SHA256 over secret + path + sorted query + body + secret, as TikTok Shop documents it. */
export function signTikTok(secret: string, path: string, query: Record<string, string>, body = ''): string {
  const params = Object.keys(query)
    .filter(k => k !== 'sign' && k !== 'access_token')
    .sort()
    .map(k => `${k}${query[k]}`)
    .join('');
  return createHmac('sha256', secret).update(`${secret}${path}${params}${body}${secret}`).digest('hex');
}

export class TokopediaClient implements ChannelReader {
  private shopCipher: string | null = null;

  constructor(private tokens: ChannelTokens, private fetchFn: FetchFn = fetch) {}

  authUrl(state: string): string {
    const url = new URL(AUTHORIZE);
    url.searchParams.set('service_id', requireEnv('TIKTOK_SHOP_SERVICE_ID'));
    url.searchParams.set('state', state);
    return url.toString();
  }

  async connect(code: string): Promise<void> {
    // "authorized_code" is TikTok's spelling, not a typo.
    this.tokens.save('TOKOPEDIA', await this.token('get', { auth_code: code, grant_type: 'authorized_code' }));
  }

  private async token(action: 'get' | 'refresh', params: Record<string, string>): Promise<ChannelToken> {
    const url = new URL(`${AUTH}/api/v2/token/${action}`);
    const query = { app_key: requireEnv('TIKTOK_SHOP_APP_KEY'), app_secret: requireEnv('TIKTOK_SHOP_APP_SECRET'), ...params };
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const label = `Tokopedia token ${action}`;
    // No retry: codes and refresh tokens are not safe to send twice.
    const data = unwrap(label, await requestJson<Reply<TokenData>>(label, url, {}, { fetchFn: this.fetchFn, retries: 0 }));
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: data.access_token_expire_in * 1000 };
  }

  private async call<T>(method: 'GET' | 'POST', path: string, query: Record<string, string> = {}, body?: unknown): Promise<T> {
    const { accessToken } = await this.tokens.current('TOKOPEDIA', t =>
      this.token('refresh', { refresh_token: t.refreshToken, grant_type: 'refresh_token' }));
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const signed: Record<string, string> = {
      ...query, app_key: requireEnv('TIKTOK_SHOP_APP_KEY'), timestamp: String(Math.floor(Date.now() / 1000)),
    };
    const url = new URL(`${API}${path}`);
    for (const [k, v] of Object.entries(signed)) url.searchParams.set(k, v);
    url.searchParams.set('sign', signTikTok(requireEnv('TIKTOK_SHOP_APP_SECRET'), path, signed, payload));
    const label = `Tokopedia ${path}`;
    return unwrap(label, await requestJson<Reply<T>>(label, url, {
      method, body: payload, headers: { 'content-type': 'application/json', 'x-tts-access-token': accessToken },
    }, { fetchFn: this.fetchFn }));
  }

  private async cipher(): Promise<string> {
    if (this.shopCipher) return this.shopCipher;
    const { shops = [] } = await this.call<{ shops?: Array<{ cipher: string }> }>('GET', '/authorization/202309/shops');
    // Guessing between shops could compare the stock with the wrong one.
    if (shops.length !== 1) throw new Error(`Expected one authorised Tokopedia shop, found ${shops.length}`);
    this.shopCipher = shops[0].cipher;
    return this.shopCipher;
  }

  private async pages<T>(path: string, body: unknown, pick: (data: Record<string, unknown>) => T[] | undefined): Promise<T[]> {
    const shop_cipher = await this.cipher();
    const out: T[] = [];
    let token = '';
    do {
      const data = await this.call<Record<string, unknown>>('POST', path,
        { shop_cipher, page_size: PAGE_SIZE, ...(token ? { page_token: token } : {}) }, body);
      out.push(...(pick(data) ?? []));
      const next = String(data.next_page_token ?? '');
      if (next && next === token) throw new Error(`Tokopedia ${path} returned the same page twice`);
      token = next;
    } while (token);
    return out;
  }

  async listings(): Promise<ChannelListing[]> {
    const products = await this.pages<Product>('/product/202309/products/search', {}, d => d.products as Product[]);
    return products.filter(isLive).flatMap(p => (p.skus ?? []).map(s => ({
      productId: p.id,
      skuId: s.id,
      sellerSku: s.seller_sku?.trim() || null,
      title: p.title,
      stock: (s.inventory ?? []).reduce((n, i) => n + i.quantity, 0),
    })));
  }

  async orders(since: Date, until: Date): Promise<ChannelOrder[]> {
    const orders = await this.pages<Order>('/order/202309/orders/search',
      { create_time_ge: unix(since), create_time_lt: unix(until) }, d => d.orders as Order[]);
    return orders.map(o => ({
      id: o.id,
      status: o.status,
      createdAt: new Date(o.create_time * 1000),
      // TikTok Shop sends one line item per unit.
      lines: (o.line_items ?? []).filter(l => l.display_status !== 'CANCELLED').map(l => ({ sellerSku: l.seller_sku?.trim() || null, title: l.product_name ?? '', qty: 1 })),
    }));
  }
}

/** A product can be live on Tokopedia only, so asking TikTok Shop for its own active ones would miss it. */
const isLive = (p: Product) =>
  p.status === 'ACTIVATE' || (p.integrated_platform_statuses ?? []).some(s => s.status === 'ACTIVATE');

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

function unwrap<T>(label: string, reply: Reply<T>): T {
  if (reply.code !== 0 || !reply.data) throw new Error(`${label} failed: ${reply.code} ${reply.message ?? ''}`.trim());
  return reply.data;
}
