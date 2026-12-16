import { describe, expect, it } from 'vitest';
import { paymentSummary, shippingLine, type WebOrder } from './webOrders';

const base: WebOrder = {
  id: 'o1', number: 'MF-261214-ABCDE', status: 'PENDING', channel: 'Website', customerName: 'Rina', email: null, phone: null,
  fulfilment: 'PICKUP', address: null, city: null, postalCode: null, notes: null, voucherCode: null,
  subtotalIdr: 485_000, discountIdr: 0, shippingIdr: 0, shippingProvider: null, shippingCode: null, shippingLabel: null, totalIdr: 485_000, createdAt: '2026-12-14T12:00:00Z', lines: [],
  xenditExternalId: 'MF-261214-ABCDE', xenditInvoiceUrl: 'https://checkout.xendit.test/x', xenditPaidMethod: null,
  paymentExpiresAt: '2026-12-14T13:27:00Z', paidAt: null, paidTwice: false,
};

describe('paymentSummary', () => {
  it('says nothing for an order that was never on Xendit', () => {
    expect(paymentSummary({ ...base, xenditExternalId: null, xenditInvoiceUrl: null, paymentExpiresAt: null })).toBeNull();
  });
  it('says an unpaid order waits on Xendit and marks itself paid, with the expiry in Jakarta time', () => {
    expect(paymentSummary(base)).toEqual({ tone: 'warn', text: 'Awaiting payment on Xendit, expires 20:27 WIB. It marks itself paid.' });
  });
  it('says how a paid order was paid', () => {
    expect(paymentSummary({ ...base, status: 'PAID', paidAt: '2026-12-14T12:30:00Z', xenditPaidMethod: 'QR_CODE · QRIS' }))
      .toEqual({ tone: 'ok', text: 'Paid on Xendit · QR_CODE · QRIS' });
    expect(paymentSummary({ ...base, status: 'SHIPPED', paidAt: '2026-12-14T12:30:00Z' })).toEqual({ tone: 'ok', text: 'Paid on Xendit' });
  });
  it('warns when Xendit money arrived on an order staff had marked paid by hand', () => {
    const s = paymentSummary({ ...base, status: 'PAID', paidAt: '2026-12-14T12:30:00Z', paidTwice: true });
    expect(s?.tone).toBe('danger');
    expect(s?.text).toMatch(/marked paid by hand/);
    expect(s?.text).toMatch(/refund/i);
  });
  it('says a cancelled unpaid order is closed', () => {
    expect(paymentSummary({ ...base, status: 'CANCELLED' })).toEqual({ tone: 'muted', text: 'Not paid. The invoice is closed.' });
  });
  it('warns loudly when money arrived on a cancelled order', () => {
    const s = paymentSummary({ ...base, status: 'CANCELLED', paidAt: '2026-12-14T12:30:00Z' });
    expect(s?.tone).toBe('danger');
    expect(s?.text).toMatch(/Paid .*485\.000.* after the order was cancelled/);
    expect(s?.text).toMatch(/Refund in Xendit/);
  });
});

describe('shippingLine', () => {
  const delivery: WebOrder = { ...base, fulfilment: 'DELIVERY', address: 'Jl. Dago 10', city: 'Bandung', postalCode: '40111' };

  it('is empty for pickup', () => {
    expect(shippingLine(base)).toBeNull();
  });
  it('names the courier the shopper picked and what they paid for it', () => {
    const line = shippingLine({ ...delivery, shippingIdr: 18_000, shippingLabel: 'JNE Reguler', shippingProvider: 'biteship', shippingCode: 'jne:reg', totalIdr: 503_000 });
    expect(line?.label).toBe('Delivery · JNE Reguler');
    expect(line?.amount.replace(/\s/g, ' ')).toBe('Rp 18.000'); // Intl puts a non-breaking space after Rp
  });
  it('tells staff to confirm the fee when delivery was not priced online', () => {
    expect(shippingLine(delivery)).toEqual({ label: 'Delivery', amount: 'Confirm with customer' });
  });
});
