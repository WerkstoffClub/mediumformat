/** Pure rules for paying a web order through Xendit. No I/O, so each rule is tested on its own. */

type Env = Record<string, string | undefined>;

const DEFAULT_WINDOW_MIN = 60;
const MIN_WINDOW_MIN = 5;
const MAX_WINDOW_MIN = 24 * 60;

/** Web checkout only sends customers to Xendit when this flag is on (and Xendit is configured). */
export function webCheckoutEnabled(env: Env = process.env): boolean {
  return ['1', 'true', 'on', 'yes'].includes((env.XENDIT_WEB_CHECKOUT ?? '').trim().toLowerCase());
}

/** How long the customer has to pay, in seconds. Stock stays reserved for this long. */
export function paymentWindowSec(env: Env = process.env): number {
  const min = Number.parseInt(env.WEB_PAYMENT_WINDOW_MIN ?? '', 10);
  if (!Number.isFinite(min) || min < 1) return DEFAULT_WINDOW_MIN * 60;
  return Math.min(Math.max(min, MIN_WINDOW_MIN), MAX_WINDOW_MIN) * 60;
}

/** Where Xendit sends the customer back to: the order page on the storefront. */
export function orderReturnUrl(env: Env, number: string): string | undefined {
  const raw = (env.STOREFRONT_URL || env.CORS_ORIGIN || '').trim();
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    return `${u.origin}${u.pathname.replace(/\/$/, '')}/order/${number}`;
  } catch {
    return undefined;
  }
}

export type InvoiceAction = 'PAY' | 'EXPIRE' | 'PAID_AFTER_CANCEL' | 'PAID_TWICE' | 'UNDERPAID' | 'IGNORE';

/** What an invoice callback means for an order. Repeats and out-of-order events are IGNOREd. */
export function decideInvoiceAction(
  order: { status: string; totalIdr: number; paidAt: Date | null },
  ev: { status: 'PAID' | 'EXPIRED' | 'OTHER'; paidAmount: number | null },
): InvoiceAction {
  if (ev.status === 'PAID') {
    if (order.status === 'CANCELLED') return order.paidAt ? 'IGNORE' : 'PAID_AFTER_CANCEL';
    // No paidAt on a paid order means staff marked it paid by hand, so this is a second payment.
    if (order.status !== 'PENDING') return order.paidAt ? 'IGNORE' : 'PAID_TWICE';
    if (ev.paidAmount !== null && ev.paidAmount < order.totalIdr) return 'UNDERPAID';
    return 'PAY';
  }
  if (ev.status === 'EXPIRED') return order.status === 'PENDING' ? 'EXPIRE' : 'IGNORE';
  return 'IGNORE';
}

export type PublicPaymentState = 'MANUAL' | 'AWAITING' | 'CHECKING' | 'PAID' | 'EXPIRED' | 'REVIEW';

/** What the storefront order page shows. CHECKING = the window has passed but Xendit has not said paid or expired yet.
 *  REVIEW = money arrived after the order was closed. */
export function publicPaymentState(
  order: { status: string; xenditExternalId: string | null; paidAt: Date | null; paymentExpiresAt: Date | null },
  now: Date,
): PublicPaymentState {
  if (!order.xenditExternalId) return 'MANUAL';
  if (order.status === 'CANCELLED') return order.paidAt ? 'REVIEW' : 'EXPIRED';
  if (order.status !== 'PENDING') return 'PAID';
  if (order.paymentExpiresAt && order.paymentExpiresAt <= now) return 'CHECKING';
  return 'AWAITING';
}

/** Phone in +country form for Xendit's `customer.mobile_number`. No plus sign and a leading 0 or 8 means Indonesia. */
export function invoicePhone(phone: string): string {
  const hasPlus = phone.trim().startsWith('+');
  const digits = phone.replace(/\D/g, '');
  if (!hasPlus && digits.startsWith('0')) return `+62${digits.slice(1)}`;
  if (!hasPlus && digits.startsWith('8')) return `+62${digits}`;
  return `+${digits}`;
}
