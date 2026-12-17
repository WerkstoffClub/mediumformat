import { api } from './client';
import { fmtIdr, type Paged } from './ops';

export type WebOrderStatus = 'PENDING' | 'PAID' | 'SHIPPED' | 'COMPLETED' | 'CANCELLED';

export interface WebOrderLine {
  id: string; releaseId: string; artist: string; title: string; format: string; unitPriceIdr: number; qty: number;
}

export interface WebOrder {
  id: string;
  number: string;
  status: WebOrderStatus;
  channel: string;
  customerName: string;
  email: string | null;
  phone: string | null;
  fulfilment: 'PICKUP' | 'DELIVERY';
  address: string | null;
  city: string | null;
  postalCode: string | null;
  notes: string | null;
  voucherCode: string | null;
  subtotalIdr: number;
  discountIdr: number;
  /** Delivery fee the shopper was quoted at checkout (inside totalIdr). 0 for pickup and orders entered by hand. */
  shippingIdr: number;
  shippingProvider: string | null;
  shippingCode: string | null;
  /** Courier the shopper picked, e.g. "JNE Reguler". Null when delivery was not priced online. */
  shippingLabel: string | null;
  totalIdr: number;
  /** Xendit invoice, set when the shopper paid (or was meant to pay) online. All null for orders paid by hand. */
  xenditExternalId: string | null;
  xenditInvoiceUrl: string | null;
  xenditPaidMethod: string | null;
  paymentExpiresAt: string | null;
  paidAt: string | null;
  /** Xendit money arrived after staff had already marked the order paid by hand. */
  paidTwice: boolean;
  createdAt: string;
  lines: WebOrderLine[];
}

export interface PaymentSummary { tone: 'ok' | 'warn' | 'danger' | 'muted'; text: string }

const jakartaClock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

/** One line on where an online payment stands; null when the order never had a Xendit invoice. */
export function paymentSummary(o: WebOrder): PaymentSummary | null {
  if (!o.xenditExternalId) return null;
  if (o.paidTwice) {
    return { tone: 'danger', text: 'Paid on Xendit and also marked paid by hand. Check whether the customer paid twice; if so, refund one payment.' };
  }
  if (o.status === 'CANCELLED') {
    return o.paidAt
      ? { tone: 'danger', text: `Paid ${fmtIdr(o.totalIdr)} on Xendit after the order was cancelled. The stock was returned. Refund in Xendit or re-sell.` }
      : { tone: 'muted', text: 'Not paid. The invoice is closed.' };
  }
  if (o.paidAt || o.status !== 'PENDING') {
    return { tone: 'ok', text: `Paid on Xendit${o.xenditPaidMethod ? ` · ${o.xenditPaidMethod}` : ''}` };
  }
  const until = o.paymentExpiresAt ? `, expires ${jakartaClock.format(new Date(o.paymentExpiresAt)).replace('.', ':')} WIB` : '';
  return { tone: 'warn', text: `Awaiting payment on Xendit${until}. It marks itself paid.` };
}

/** The delivery row for the order detail; null for pickup. */
export function shippingLine(o: WebOrder): { label: string; amount: string } | null {
  if (o.fulfilment !== 'DELIVERY') return null;
  if (!o.shippingLabel) return { label: 'Delivery', amount: 'Confirm with customer' };
  return { label: `Delivery · ${o.shippingLabel}`, amount: fmtIdr(o.shippingIdr) };
}

export const WEB_ORDER_STATUS_LABEL: Record<WebOrderStatus, string> = {
  PENDING: 'Awaiting payment', PAID: 'Paid', SHIPPED: 'Shipped', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
};

export async function getWebOrders(f: { status?: WebOrderStatus; q?: string; page?: number; limit?: number }) {
  const res = await api.get<Paged<WebOrder> & { pending: number }>('/web-orders', { params: f });
  return res.data;
}

export async function setWebOrderStatus(id: string, status: WebOrderStatus) {
  const res = await api.patch<WebOrder>(`/web-orders/${id}/status`, { status });
  return res.data;
}

export interface NewOrderInput {
  customerName: string;
  email?: string;
  phone?: string;
  channel: string;
  fulfilment: 'PICKUP' | 'DELIVERY';
  address?: string;
  city?: string;
  postalCode?: string;
  notes?: string;
  voucherCode?: string;
  paid?: boolean;
  lines: Array<{ releaseId: string; qty: number }>;
}

/** Back-office "New order": priced and stock-reserved server-side, stored in MF. */
export async function createBackofficeOrder(input: NewOrderInput) {
  const res = await api.post<WebOrder>('/web-orders', input);
  return res.data;
}

export interface WebOrderEdit {
  customerName?: string;
  email?: string;
  phone?: string;
  channel?: string;
  fulfilment?: 'PICKUP' | 'DELIVERY';
  address?: string;
  city?: string;
  postalCode?: string;
  notes?: string;
  /** ISO date-time: back-date when the order was placed. */
  placedAt?: string;
  lines?: Array<{ id: string; unitPriceIdr: number }>;
  discountIdr?: number;
  shippingIdr?: number;
}

/** Admin: correct an order (contact, address, date, prices, discount, delivery fee). */
export async function updateWebOrder(id: string, input: WebOrderEdit): Promise<WebOrder> {
  return (await api.patch<WebOrder>(`/web-orders/${id}`, input)).data;
}
