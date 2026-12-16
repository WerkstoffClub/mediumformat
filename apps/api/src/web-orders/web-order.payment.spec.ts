import {
  decideInvoiceAction, invoicePhone, orderReturnUrl, paymentWindowSec, publicPaymentState, webCheckoutEnabled,
} from './web-order.payment';

describe('webCheckoutEnabled', () => {
  it('is off unless the flag is explicitly on', () => {
    expect(webCheckoutEnabled({})).toBe(false);
    expect(webCheckoutEnabled({ XENDIT_WEB_CHECKOUT: '' })).toBe(false);
    expect(webCheckoutEnabled({ XENDIT_WEB_CHECKOUT: 'off' })).toBe(false);
    expect(webCheckoutEnabled({ XENDIT_WEB_CHECKOUT: '0' })).toBe(false);
  });
  it('accepts 1, true, on and yes in any case', () => {
    for (const v of ['1', 'true', 'TRUE', 'on', 'On', 'yes']) expect(webCheckoutEnabled({ XENDIT_WEB_CHECKOUT: v })).toBe(true);
  });
});

describe('paymentWindowSec', () => {
  it('defaults to 60 minutes', () => {
    expect(paymentWindowSec({})).toBe(3600);
    expect(paymentWindowSec({ WEB_PAYMENT_WINDOW_MIN: 'abc' })).toBe(3600);
    expect(paymentWindowSec({ WEB_PAYMENT_WINDOW_MIN: '0' })).toBe(3600);
  });
  it('reads minutes from the env and keeps it between 5 minutes and 24 hours', () => {
    expect(paymentWindowSec({ WEB_PAYMENT_WINDOW_MIN: '90' })).toBe(5400);
    expect(paymentWindowSec({ WEB_PAYMENT_WINDOW_MIN: '1' })).toBe(300);
    expect(paymentWindowSec({ WEB_PAYMENT_WINDOW_MIN: '99999' })).toBe(86_400);
  });
});

describe('orderReturnUrl', () => {
  it('uses STOREFRONT_URL and drops a trailing slash', () => {
    expect(orderReturnUrl({ STOREFRONT_URL: 'https://mediumformat.info/' }, 'MF-261214-ABCDE')).toBe('https://mediumformat.info/order/MF-261214-ABCDE');
  });
  it('falls back to CORS_ORIGIN', () => {
    expect(orderReturnUrl({ CORS_ORIGIN: 'https://mediumformat.info' }, 'MF-1')).toBe('https://mediumformat.info/order/MF-1');
  });
  it('prefers STOREFRONT_URL over CORS_ORIGIN', () => {
    expect(orderReturnUrl({ STOREFRONT_URL: 'https://shop.test', CORS_ORIGIN: 'https://other.test' }, 'MF-1')).toBe('https://shop.test/order/MF-1');
  });
  it('returns nothing when no usable http(s) base is set', () => {
    expect(orderReturnUrl({}, 'MF-1')).toBeUndefined();
    expect(orderReturnUrl({ STOREFRONT_URL: 'not a url' }, 'MF-1')).toBeUndefined();
    expect(orderReturnUrl({ STOREFRONT_URL: 'javascript:alert(1)' }, 'MF-1')).toBeUndefined();
  });
});

describe('decideInvoiceAction', () => {
  const pending = { status: 'PENDING', totalIdr: 485_000, paidAt: null } as const;
  const paid = { event: { status: 'PAID' as const, paidAmount: 485_000 } };

  it('marks a pending order paid', () => {
    expect(decideInvoiceAction(pending, paid.event)).toBe('PAY');
  });
  it('accepts a paid event with no amount (older callbacks) and an overpayment', () => {
    expect(decideInvoiceAction(pending, { status: 'PAID', paidAmount: null })).toBe('PAY');
    expect(decideInvoiceAction(pending, { status: 'PAID', paidAmount: 500_000 })).toBe('PAY');
  });
  it('does not mark an underpaid order paid', () => {
    expect(decideInvoiceAction(pending, { status: 'PAID', paidAmount: 484_999 })).toBe('UNDERPAID');
  });
  it('ignores a repeated paid callback', () => {
    expect(decideInvoiceAction({ status: 'PAID', totalIdr: 485_000, paidAt: new Date() }, paid.event)).toBe('IGNORE');
    expect(decideInvoiceAction({ status: 'SHIPPED', totalIdr: 485_000, paidAt: new Date() }, paid.event)).toBe('IGNORE');
  });
  it('flags Xendit money on an order staff had already marked paid by hand, once', () => {
    for (const status of ['PAID', 'SHIPPED', 'COMPLETED']) {
      expect(decideInvoiceAction({ status, totalIdr: 485_000, paidAt: null }, paid.event)).toBe('PAID_TWICE');
    }
  });
  it('flags money that arrives after the order was cancelled, once', () => {
    expect(decideInvoiceAction({ status: 'CANCELLED', totalIdr: 485_000, paidAt: null }, paid.event)).toBe('PAID_AFTER_CANCEL');
    expect(decideInvoiceAction({ status: 'CANCELLED', totalIdr: 485_000, paidAt: new Date() }, paid.event)).toBe('IGNORE');
  });
  it('expires only a pending order', () => {
    expect(decideInvoiceAction(pending, { status: 'EXPIRED', paidAmount: null })).toBe('EXPIRE');
    expect(decideInvoiceAction({ status: 'PAID', totalIdr: 1, paidAt: new Date() }, { status: 'EXPIRED', paidAmount: null })).toBe('IGNORE');
    expect(decideInvoiceAction({ status: 'CANCELLED', totalIdr: 1, paidAt: null }, { status: 'EXPIRED', paidAmount: null })).toBe('IGNORE');
  });
  it('ignores other invoice states', () => {
    expect(decideInvoiceAction(pending, { status: 'OTHER', paidAmount: null })).toBe('IGNORE');
  });
});

describe('publicPaymentState', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const later = new Date('2026-12-14T10:30:00Z');
  const earlier = new Date('2026-12-14T09:30:00Z');
  const base = { status: 'PENDING', xenditExternalId: 'MF-1', paidAt: null, paymentExpiresAt: later } as const;

  it('is MANUAL for an order that never had an invoice', () => {
    expect(publicPaymentState({ ...base, xenditExternalId: null, paymentExpiresAt: null }, now)).toBe('MANUAL');
  });
  it('is AWAITING while the invoice is open', () => {
    expect(publicPaymentState(base, now)).toBe('AWAITING');
  });
  it('is CHECKING once the window has passed, until Xendit says paid or expired', () => {
    expect(publicPaymentState({ ...base, paymentExpiresAt: earlier }, now)).toBe('CHECKING');
  });
  it('is PAID for paid, shipped and completed orders', () => {
    for (const status of ['PAID', 'SHIPPED', 'COMPLETED'] as const) expect(publicPaymentState({ ...base, status, paidAt: now }, now)).toBe('PAID');
  });
  it('is EXPIRED for a cancelled order with no payment', () => {
    expect(publicPaymentState({ ...base, status: 'CANCELLED' }, now)).toBe('EXPIRED');
  });
  it('is REVIEW when money arrived on a cancelled order', () => {
    expect(publicPaymentState({ ...base, status: 'CANCELLED', paidAt: now }, now)).toBe('REVIEW');
  });
});

describe('invoicePhone', () => {
  it('writes an Indonesian number in +62 form for Xendit', () => {
    expect(invoicePhone('0812 3456 7890')).toBe('+6281234567890');
    expect(invoicePhone('+62 812-3456-7890')).toBe('+6281234567890');
    expect(invoicePhone('6281234567890')).toBe('+6281234567890');
    expect(invoicePhone('(0812) 3456 7890')).toBe('+6281234567890');
    expect(invoicePhone('812 3456 7890')).toBe('+6281234567890');
  });
  it('leaves a number it cannot place alone rather than guessing a country', () => {
    expect(invoicePhone('+65 9123 4567')).toBe('+6591234567');
  });
});
