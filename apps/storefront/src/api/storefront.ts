import axios, { AxiosError } from 'axios';

/**
 * Storefront API client — read-only calls against the public
 * /api/v1/storefront/* endpoints. No auth headers required.
 */

const BASE_URL = '/api/v1';

export const api = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
});

// ---------------------------------------------------------------------------
// Types (loose — mirror the API shape without importing Prisma types)
// ---------------------------------------------------------------------------

export type RecordFormat =
  | 'LP'
  | 'TWO_LP'
  | 'THREE_LP'
  | 'TWELVE_INCH'
  | 'SEVEN_INCH'
  | 'CD'
  | 'TWO_CD'
  | 'CASSETTE'
  | 'MERCH';

export type RecordCondition =
  | 'M'
  | 'NM'
  | 'VG_PLUS'
  | 'VG'
  | 'G_PLUS'
  | 'G'
  | 'F'
  | 'P';

export interface TrackPreview {
  provider?: string;
  url: string;
  durationSec?: number;
}

export interface ReleaseTrack {
  position?: string;
  title: string;
  durationSec?: number;
  duration?: string;
  /** Array, or the back-office's `{ apple, upload, bandcamp, soundcloud }` map. Read via lib/preview. */
  previews?: TrackPreview[] | Partial<Record<'apple' | 'upload' | 'bandcamp' | 'soundcloud', string>>;
}

export interface Release {
  id: string;
  slug: string | null;
  artist: string;
  title: string;
  label: string | null;
  catNumber: string | null;
  year: number | null;
  format: RecordFormat;
  genre: string | null;
  condition: RecordCondition;
  priceIdr: number;
  stock: number;
  imageUrl: string | null;
  gallery: unknown;
  notes: string | null;
  tracks?: ReleaseTrack[] | null;
  featured?: boolean;
  preorder?: boolean;
  preorderEta?: string | null;
  onSale?: boolean;
  compareAtIdr?: number | null;
  mediaGrade?: RecordCondition | null;
  sleeveGrade?: RecordCondition | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface Post {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  body: string;
  coverUrl: string | null;
  category: string;
  status: string;
  publishedAt: string | null;
  authorId: string;
}

export interface NewsletterResult {
  email?: string;
  already?: boolean;
  id?: string;
  createdAt?: string;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

const unwrap = (err: unknown, fallback: string): never => {
  if (err instanceof AxiosError) {
    const status = err.response?.status ?? 0;
    const data = err.response?.data as { message?: string } | undefined;
    throw new ApiError(status, data?.message ?? err.message ?? fallback);
  }
  if (err instanceof Error) throw new ApiError(0, err.message);
  throw new ApiError(0, fallback);
};

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export interface ReleaseListParams {
  page?: number;
  limit?: number;
  format?: RecordFormat | '';
  q?: string;
}

export async function listReleases(params: ReleaseListParams = {}): Promise<Release[]> {
  try {
    const res = await api.get<Release[]>('/storefront/releases', {
      params: {
        page: params.page,
        limit: params.limit,
        format: params.format || undefined,
        q: params.q || undefined,
      },
    });
    return Array.isArray(res.data) ? res.data : [];
  } catch (err) {
    return unwrap(err, 'Failed to load releases');
  }
}

export async function getRelease(slug: string): Promise<Release | null> {
  try {
    const res = await api.get<Release>(`/storefront/releases/${encodeURIComponent(slug)}`);
    return res.data;
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) return null;
    return unwrap(err, 'Failed to load release');
  }
}

export async function listPreorders(): Promise<Release[]> {
  try {
    const res = await api.get<Release[]>('/storefront/preorders');
    return Array.isArray(res.data) ? res.data : [];
  } catch (err) {
    return unwrap(err, 'Failed to load preorders');
  }
}

export async function listPosts(limit?: number): Promise<Post[]> {
  try {
    const res = await api.get<Post[]>('/storefront/posts');
    const posts = Array.isArray(res.data) ? res.data : [];
    return typeof limit === 'number' ? posts.slice(0, limit) : posts;
  } catch (err) {
    return unwrap(err, 'Failed to load posts');
  }
}

export async function getPost(slug: string): Promise<Post | null> {
  try {
    const res = await api.get<Post>(`/storefront/posts/${encodeURIComponent(slug)}`);
    return res.data;
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) return null;
    return unwrap(err, 'Failed to load post');
  }
}

// ---------------------------------------------------------------------------
// Category pages (public, published only)
// ---------------------------------------------------------------------------

export type CategoryPageTemplate = 'FULL_HERO' | 'HALF_HERO' | 'TEXT_HERO' | 'NO_HERO';
export type CategoryPageStatus   = 'DRAFT' | 'PUBLISHED';
export type CategoryPageKind = 'PRODUCT_PAGE' | 'NEWS_CATEGORY' | 'CONTENT_PAGE';

export interface CategoryPage {
  id: string;
  slug: string;
  title: string;
  formatFilter: RecordFormat | null;
  template: CategoryPageTemplate;
  kind: CategoryPageKind;
  newsCategoryKey: string | null;
  posts?: Post[];          // present only for NEWS_CATEGORY pages (embedded by the resolver)
  kicker: string | null;
  headline: string | null;
  salesCopy: string | null;
  body?: string | null;
  heroImageUrl: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  status: CategoryPageStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function getCategoryPage(slug: string): Promise<CategoryPage | null> {
  try {
    const res = await api.get<CategoryPage>(
      `/storefront/category-pages/${encodeURIComponent(slug)}`,
    );
    return res.data;
  } catch (err) {
    if (err instanceof AxiosError && err.response?.status === 404) return null;
    return unwrap(err, 'Failed to load page');
  }
}

export async function subscribeNewsletter(email: string): Promise<NewsletterResult> {
  try {
    const res = await api.post<NewsletterResult>('/storefront/newsletter/subscribe', {
      email,
      source: 'STOREFRONT',
    });
    return res.data;
  } catch (err) {
    return unwrap(err, 'Subscription failed');
  }
}

// ---------------------------------------------------------------------------
// Checkout — POST /storefront/orders (prices + stock resolved server-side)
// ---------------------------------------------------------------------------

export interface PlaceOrderInput {
  customerName: string;
  email: string;
  phone: string;
  fulfilment: 'PICKUP' | 'DELIVERY';
  address?: string;
  city?: string;
  postalCode?: string;
  notes?: string;
  voucherCode?: string;
  /** Courier service picked from the quotes. Only the code is sent; the server prices it again. */
  shippingCode?: string;
  lines: Array<{ releaseId: string; qty: number }>;
}

export interface PlacedOrder {
  number: string;
  status: string;
  customerName: string;
  fulfilment: 'PICKUP' | 'DELIVERY';
  subtotalIdr: number;
  discountIdr: number;
  /** Delivery fee already inside totalIdr. 0 for pickup, or for delivery confirmed by staff. */
  shippingIdr: number;
  /** Courier the shopper picked, e.g. "JNE Reguler". Null for pickup and for delivery confirmed by staff. */
  shippingLabel: string | null;
  totalIdr: number;
  voucherCode: string | null;
  createdAt: string;
  lines: Array<{ releaseId: string; artist: string; title: string; format: string; unitPriceIdr: number; qty: number }>;
  /** Present when the order is paid online: send the shopper here to pay. */
  paymentUrl?: string;
  paymentExpiresAt?: string;
}

export interface CheckoutOptions {
  /** True when placing an order sends the shopper to Xendit. */
  onlinePayment: boolean;
  /** Minutes the items are held while the shopper pays. */
  paymentWindowMin: number;
  /** True when delivery is priced at checkout (and so paid online). False = staff confirm the delivery fee. */
  shippingQuotes: boolean;
}

export interface ShippingOption {
  code: string;
  label: string;
  /** e.g. "2 - 3 days". Can be empty. */
  etaText: string;
  priceIdr: number;
}

/** Where an order's payment stands. REVIEW = money arrived after the order was closed. */
export type PaymentState = 'MANUAL' | 'AWAITING' | 'CHECKING' | 'PAID' | 'EXPIRED' | 'REVIEW';

/** What the order page may show: no name, phone, email or address. */
export interface OrderStatusView {
  number: string;
  status: string;
  fulfilment: 'PICKUP' | 'DELIVERY';
  subtotalIdr: number;
  discountIdr: number;
  shippingIdr: number;
  shippingLabel: string | null;
  totalIdr: number;
  voucherCode: string | null;
  createdAt: string;
  paymentExpiresAt: string | null;
  paymentState: PaymentState;
  paymentUrl?: string;
  lines: PlacedOrder['lines'];
}

/** Turns an API error into one sentence a shopper can act on. */
export function checkoutErrorMessage(err: unknown): string {
  if (err instanceof AxiosError) {
    if (err.response?.status === 429) return 'Too many attempts. Wait a minute, then place the order again.';
    // Only 400/409 carry messages written for shoppers (validation, stock, voucher).
    const status = err.response?.status;
    const msg = (err.response?.data as { message?: string | string[] } | undefined)?.message;
    if (status === 400 && Array.isArray(msg)) return 'Check your details: ' + msg.join('; ') + '.';
    // 502/503 are the payment or courier provider being unavailable; the API words those for shoppers too.
    if ((status === 400 || status === 409 || status === 502 || status === 503) && typeof msg === 'string') return msg;
    if (!err.response) return 'Could not reach the shop. Check your connection and try again.';
  }
  return 'Something went wrong placing your order. Please try again.';
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlacedOrder> {
  const res = await api.post<PlacedOrder>('/storefront/orders', input);
  return res.data;
}

/** Falls back to manual payment (no "Pay now") when the shop cannot say. */
export async function getCheckoutOptions(): Promise<CheckoutOptions> {
  try {
    const res = await api.get<CheckoutOptions>('/storefront/orders/options');
    return res.data;
  } catch {
    return { onlinePayment: false, paymentWindowMin: 60, shippingQuotes: false };
  }
}

/** One sentence for when courier prices cannot be shown. */
export function quoteErrorMessage(err: unknown): string {
  if (err instanceof AxiosError) {
    if (err.response?.status === 429) return 'Too many tries. Wait a minute, then check delivery prices again.';
    const msg = (err.response?.data as { message?: unknown } | undefined)?.message;
    if ((err.response?.status === 502 || err.response?.status === 503 || err.response?.status === 409) && typeof msg === 'string') return msg;
    if (!err.response) return 'Could not reach the shop. Check your connection and try again.';
  }
  return 'Could not load delivery prices. Try again, or choose pick up in store.';
}

/** Courier prices for this cart. An empty list means no courier serves that postal code. */
export async function getShippingQuotes(postalCode: string, lines: Array<{ releaseId: string; qty: number }>): Promise<ShippingOption[]> {
  const res = await api.post<{ options: ShippingOption[] }>('/storefront/shipping/quotes', { postalCode, lines });
  return [...res.data.options].sort((a, b) => a.priceIdr - b.priceIdr);
}

/** null when the order is unknown or the shop cannot be reached. */
export async function getOrderStatus(number: string): Promise<OrderStatusView | null> {
  try {
    const res = await api.get<OrderStatusView>(`/storefront/orders/${encodeURIComponent(number)}`);
    return res.data;
  } catch {
    return null;
  }
}

export async function checkVoucher(code: string, subtotalIdr: number) {
  const res = await api.post<{ valid: boolean; discountIdr: number; reason?: string }>(
    '/storefront/vouchers/validate', { code, subtotalIdr },
  );
  return res.data;
}
