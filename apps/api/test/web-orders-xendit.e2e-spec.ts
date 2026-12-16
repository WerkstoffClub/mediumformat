import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { WebOrdersService } from '../src/web-orders/web-orders.service';

/** Web checkout paid through Xendit, against a real database and a local stand-in for the Xendit API. */
describe('Web checkout with Xendit (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let xendit: http.Server;
  let xenditCalls: Array<{ url: string; auth?: string; body: Record<string, unknown> }> = [];
  let xenditFails = false;
  /** What the stand-in answers when asked for an invoice; an invoice not listed here is a 404. */
  let invoices: Record<string, Record<string, unknown>> = {};
  let ip = 0;
  let staffToken: string;
  const CALLBACK = 'cb-token-for-tests';
  const ARTIST = 'WEB PAY E2E';
  const rel: Record<string, string> = {};

  // Every request gets its own client IP (trust proxy is on) so the 5-orders-a-minute limit does not interfere.
  const api = () => ({
    post: (path: string) => request(app.getHttpServer()).post(path).set('X-Forwarded-For', `10.9.0.${++ip}`),
    get: (path: string) => request(app.getHttpServer()).get(path).set('X-Forwarded-For', `10.9.0.${++ip}`),
  });
  const stockOf = async (key: string) => (await prisma.release.findUniqueOrThrow({ where: { id: rel[key] } })).stock;
  const orderRow = (number: string) => prisma.webOrder.findUniqueOrThrow({ where: { number } });
  const callback = (body: Record<string, unknown>, token = CALLBACK) =>
    api().post('/api/v1/webhooks/xendit/invoice').set('x-callback-token', token).send(body);

  const customer = { customerName: 'Rina Pelanggan', email: 'rina@example.com', phone: '0812 3456 7890', fulfilment: 'PICKUP' as const };
  const place = (lines: Array<{ releaseId: string; qty: number }>, extra: Record<string, unknown> = {}) =>
    api().post('/api/v1/storefront/orders').send({ ...customer, lines, ...extra });
  const placeLp = (extra: Record<string, unknown> = {}) => place([{ releaseId: rel.lp, qty: 1 }], extra);
  const paidEvent = (res: request.Response, extra: Record<string, unknown> = {}) => ({
    id: `inv_${res.body.number}`, external_id: res.body.number, status: 'PAID',
    payment_method: 'QR_CODE', payment_channel: 'QRIS', paid_at: '2026-12-14T10:00:00.000Z', paid_amount: res.body.totalIdr, ...extra,
  });

  beforeAll(async () => {
    xendit = http.createServer((req, res) => {
      let raw = '';
      req.on('data', c => (raw += c));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : {};
        xenditCalls.push({ url: req.url ?? '', auth: req.headers.authorization, body });
        if (xenditFails) { res.writeHead(500); res.end('{}'); return; }
        if (req.method === 'GET') {
          const found = invoices[decodeURIComponent((req.url ?? '').split('/').pop() ?? '')];
          res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(found ?? { error_code: 'INVOICE_NOT_FOUND_ERROR' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: `inv_${body.external_id ?? 'x'}`, external_id: body.external_id, status: 'PENDING',
          invoice_url: `https://checkout.xendit.test/${body.external_id}`,
          expiry_date: new Date(Date.now() + Number(body.invoice_duration ?? 900) * 1000).toISOString(),
        }));
      });
    });
    await new Promise<void>(r => xendit.listen(0, '127.0.0.1', r));
    process.env.XENDIT_API_URL = `http://127.0.0.1:${(xendit.address() as AddressInfo).port}`;
    process.env.XENDIT_SECRET_KEY = 'xnd_development_test';
    process.env.XENDIT_CALLBACK_TOKEN = CALLBACK;
    process.env.XENDIT_WEB_CHECKOUT = 'on';
    process.env.STOREFRONT_URL = 'https://shop.test';
    delete process.env.WEB_PAYMENT_WINDOW_MIN;

    const module: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', 1);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = module.get(PrismaService);

    await cleanup();
    for (const [key, priceIdr, stock] of [['lp', 485_000, 50], ['cd', 195_000, 2]] as const) {
      const r = await prisma.release.create({ data: { artist: ARTIST, title: key, format: key === 'lp' ? 'LP' : 'CD', condition: 'M', priceIdr, stock } });
      rel[key] = r.id;
    }
    await prisma.voucher.create({ data: { code: 'WEBPAY10', kind: 'PERCENT', value: 10, usageLimit: 5 } });
    await prisma.user.deleteMany({ where: { email: 'web-shop@test.com' } });
    await prisma.user.create({ data: { email: 'web-shop@test.com', name: 'Shop', passwordHash: await bcrypt.hash('pass', 10), role: 'SHOPKEEPER' } });
    staffToken = (await api().post('/api/v1/auth/login').send({ email: 'web-shop@test.com', password: 'pass' })).body.accessToken;
  });

  async function cleanup() {
    await prisma.webOrder.deleteMany({ where: { lines: { some: { artist: ARTIST } } } });
    await prisma.release.deleteMany({ where: { artist: ARTIST } });
    await prisma.voucher.deleteMany({ where: { code: 'WEBPAY10' } });
    await prisma.user.deleteMany({ where: { email: 'web-shop@test.com' } });
  }

  afterAll(async () => {
    await cleanup();
    await app.close();
    await new Promise(r => xendit.close(r));
  });

  beforeEach(() => {
    xenditCalls = []; xenditFails = false; invoices = {};
    process.env.XENDIT_WEB_CHECKOUT = 'on';
    process.env.XENDIT_SECRET_KEY = 'xnd_development_test';
  });

  it('creates a pending order with a Xendit invoice for the order total and returns the payment link', async () => {
    const before = await stockOf('lp');
    const res = await placeLp({ voucherCode: 'webpay10' }).expect(201);
    expect(res.body.number).toMatch(/^MF-\d{6}-[A-Z2-9]{5}$/);
    expect(res.body).toMatchObject({ status: 'PENDING', subtotalIdr: 485_000, discountIdr: 48_500, totalIdr: 436_500 });
    expect(res.body.paymentUrl).toBe(`https://checkout.xendit.test/${res.body.number}`);
    expect(new Date(res.body.paymentExpiresAt).getTime()).toBeGreaterThan(Date.now() + 50 * 60_000);

    expect(xenditCalls).toHaveLength(1);
    expect(xenditCalls[0].url).toBe('/v2/invoices');
    expect(xenditCalls[0].auth).toBe(`Basic ${Buffer.from('xnd_development_test:').toString('base64')}`);
    expect(xenditCalls[0].body).toMatchObject({
      external_id: res.body.number, amount: 436_500, currency: 'IDR', invoice_duration: 3600,
      success_redirect_url: `https://shop.test/order/${res.body.number}`,
      failure_redirect_url: `https://shop.test/order/${res.body.number}`,
      customer: { given_names: 'Rina Pelanggan', email: 'rina@example.com', mobile_number: '+6281234567890' },
    });
    expect(xenditCalls[0].body.payment_methods).toEqual(expect.arrayContaining(['QRIS', 'BCA', 'OVO']));
    expect(xenditCalls[0].body.payment_methods).not.toContain('CREDIT_CARD');

    const row = await orderRow(res.body.number);
    expect(row).toMatchObject({
      status: 'PENDING', xenditExternalId: res.body.number, xenditInvoiceId: `inv_${res.body.number}`,
      xenditInvoiceUrl: res.body.paymentUrl, paidAt: null,
    });
    expect(row.paymentExpiresAt).not.toBeNull();
    expect(await stockOf('lp')).toBe(before - 1);
  });

  it('marks the order paid from the callback, once, and rejects a wrong token', async () => {
    const res = await placeLp().expect(201);
    const before = await stockOf('lp');
    const event = paidEvent(res);
    await callback(event, 'wrong').expect(401);
    expect((await orderRow(res.body.number)).status).toBe('PENDING');
    await callback(event).expect(200).expect({ handled: true });
    await callback(event).expect(200);
    const row = await orderRow(res.body.number);
    expect(row).toMatchObject({ status: 'PAID', xenditPaidMethod: 'QR_CODE · QRIS' });
    expect(row.paidAt?.toISOString()).toBe('2026-12-14T10:00:00.000Z');
    expect(await stockOf('lp')).toBe(before);
  });

  it('does not mark an underpaid invoice as paid', async () => {
    const res = await placeLp().expect(201);
    await callback(paidEvent(res, { paid_amount: res.body.totalIdr - 1 })).expect(200);
    const row = await orderRow(res.body.number);
    expect(row.status).toBe('PENDING');
    expect(row.paidAt).toBeNull();
  });

  it('cancels an expired order, returns its stock and its voucher use, and does it only once', async () => {
    const usageBefore = (await prisma.voucher.findUniqueOrThrow({ where: { code: 'WEBPAY10' } })).usageCount;
    const stockBefore = await stockOf('lp');
    const res = await placeLp({ voucherCode: 'WEBPAY10' }).expect(201);
    expect(await stockOf('lp')).toBe(stockBefore - 1);
    expect((await prisma.voucher.findUniqueOrThrow({ where: { code: 'WEBPAY10' } })).usageCount).toBe(usageBefore + 1);

    const expired = { id: `inv_${res.body.number}`, external_id: res.body.number, status: 'EXPIRED' };
    await callback(expired).expect(200).expect({ handled: true });
    await callback(expired).expect(200);
    expect((await orderRow(res.body.number)).status).toBe('CANCELLED');
    expect(await stockOf('lp')).toBe(stockBefore);
    expect((await prisma.voucher.findUniqueOrThrow({ where: { code: 'WEBPAY10' } })).usageCount).toBe(usageBefore);
  });

  it('keeps a cancelled order cancelled when money still arrives, and flags it for review', async () => {
    const res = await placeLp().expect(201);
    await callback({ id: `inv_${res.body.number}`, external_id: res.body.number, status: 'EXPIRED' }).expect(200);
    const stockCancelled = await stockOf('lp');
    await callback(paidEvent(res)).expect(200);
    await callback(paidEvent(res)).expect(200);
    const row = await orderRow(res.body.number);
    expect(row.status).toBe('CANCELLED');
    expect(row.paidAt).not.toBeNull();
    expect(await stockOf('lp')).toBe(stockCancelled);
    const view = await api().get(`/api/v1/storefront/orders/${res.body.number}`).expect(200);
    expect(view.body.paymentState).toBe('REVIEW');
    expect(view.body.paymentUrl).toBeUndefined();
  });

  it('cancels the order, returns the stock and answers 502 when Xendit is down', async () => {
    const before = await stockOf('lp');
    const t0 = new Date();
    xenditFails = true;
    const res = await placeLp().expect(502);
    expect(res.body.message).toMatch(/payment/i);
    expect(await stockOf('lp')).toBe(before);
    const made = await prisma.webOrder.findMany({ where: { createdAt: { gte: t0 }, lines: { some: { releaseId: rel.lp } } } });
    expect(made).toHaveLength(1);
    expect(made[0].status).toBe('CANCELLED');
  });

  it('still refuses to oversell before any invoice is made', async () => {
    await place([{ releaseId: rel.cd, qty: 3 }]).expect(409);
    expect(xenditCalls).toHaveLength(0);
  });

  it('keeps the manual flow when the flag is off', async () => {
    process.env.XENDIT_WEB_CHECKOUT = 'off';
    const res = await placeLp().expect(201);
    expect(res.body.paymentUrl).toBeUndefined();
    expect(xenditCalls).toHaveLength(0);
    const row = await orderRow(res.body.number);
    expect(row).toMatchObject({ status: 'PENDING', xenditExternalId: null, xenditInvoiceUrl: null });
    const view = await api().get(`/api/v1/storefront/orders/${res.body.number}`).expect(200);
    expect(view.body.paymentState).toBe('MANUAL');
  });

  it('keeps the manual flow when Xendit is not configured', async () => {
    delete process.env.XENDIT_SECRET_KEY;
    const res = await placeLp().expect(201);
    expect(res.body.paymentUrl).toBeUndefined();
    expect(xenditCalls).toHaveLength(0);
  });

  it('shows a public order status without any personal data', async () => {
    const res = await placeLp().expect(201);
    const view = await api().get(`/api/v1/storefront/orders/${res.body.number}`).expect(200);
    expect(view.body).toMatchObject({
      number: res.body.number, status: 'PENDING', paymentState: 'AWAITING', totalIdr: 485_000,
      paymentUrl: `https://checkout.xendit.test/${res.body.number}`,
    });
    expect(view.body.lines[0]).toMatchObject({ artist: ARTIST, qty: 1 });
    const text = JSON.stringify(view.body);
    for (const secret of ['Rina', 'rina@example.com', '0812', 'customerName', 'email', 'phone', 'address']) expect(text).not.toContain(secret);

    await callback(paidEvent(res)).expect(200);
    const paid = await api().get(`/api/v1/storefront/orders/${res.body.number}`).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', paymentState: 'PAID' });
    expect(paid.body.paymentUrl).toBeUndefined();
  });

  const staffMove = async (number: string, status: string) => {
    const { id } = await orderRow(number);
    return request(app.getHttpServer()).patch(`/api/v1/web-orders/${id}/status`).set('Authorization', `Bearer ${staffToken}`).send({ status });
  };
  const expireCalls = () => xenditCalls.filter(c => c.url.endsWith('/expire!')).map(c => c.url);

  it('closes the open Xendit invoice when staff cancel an unpaid order, so it cannot be paid later', async () => {
    const res = await placeLp().expect(201);
    const stockBefore = await stockOf('lp');
    expect((await staffMove(res.body.number, 'CANCELLED')).status).toBe(200);
    expect(expireCalls()).toEqual([`/invoices/inv_${res.body.number}/expire!`]);
    expect(await stockOf('lp')).toBe(stockBefore + 1);
  });

  it('closes the open Xendit invoice when staff mark an unpaid order paid by hand', async () => {
    const res = await placeLp().expect(201);
    expect((await staffMove(res.body.number, 'PAID')).status).toBe(200);
    expect(expireCalls()).toEqual([`/invoices/inv_${res.body.number}/expire!`]);
    expect((await orderRow(res.body.number)).status).toBe('PAID');
  });

  it('records and flags Xendit money on an order staff had already marked paid by hand', async () => {
    const res = await placeLp().expect(201);
    await staffMove(res.body.number, 'PAID');
    expect((await orderRow(res.body.number)).paidTwice).toBe(false);
    await callback(paidEvent(res)).expect(200);
    await callback(paidEvent(res)).expect(200);
    expect(await orderRow(res.body.number)).toMatchObject({
      status: 'PAID', paidTwice: true, paidAt: new Date('2026-12-14T10:00:00.000Z'), xenditPaidMethod: 'QR_CODE · QRIS',
    });
  });

  it('finds a payment whose callback was lost when staff mark the order paid or cancel it', async () => {
    for (const [status, paidTwice] of [['PAID', true], ['CANCELLED', false]] as const) {
      const res = await placeLp().expect(201);
      invoices[`inv_${res.body.number}`] = paidEvent(res);
      const moved = await staffMove(res.body.number, status);
      expect(moved.body).toMatchObject({ status, paidTwice, paidAt: '2026-12-14T10:00:00.000Z' });
    }
  });

  it('never loses a payment when staff cancel at the same moment', async () => {
    for (let i = 0; i < 15; i++) {
      const res = await placeLp().expect(201);
      const before = await stockOf('lp');
      await Promise.all([staffMove(res.body.number, 'CANCELLED'), callback(paidEvent(res))]);
      const row = await orderRow(res.body.number);
      expect(row.status).toBe('CANCELLED');
      expect(row.paidAt).not.toBeNull();
      expect(await stockOf('lp')).toBe(before + 1);
    }
  });

  describe('orders past their payment window with no callback', () => {
    const reconcile = () => app.get(WebOrdersService).reconcileOverdue();
    const overdue = async (minutes = 10) => {
      const res = await placeLp().expect(201);
      await prisma.webOrder.update({ where: { number: res.body.number }, data: { paymentExpiresAt: new Date(Date.now() - minutes * 60_000) } });
      return res;
    };
    const view = async (number: string) => (await api().get(`/api/v1/storefront/orders/${number}`).expect(200)).body.paymentState;

    it('cancels the order and returns the stock once Xendit says the invoice expired', async () => {
      const before = await stockOf('lp');
      const res = await overdue();
      expect(await view(res.body.number)).toBe('CHECKING');
      invoices[`inv_${res.body.number}`] = { id: `inv_${res.body.number}`, external_id: res.body.number, status: 'EXPIRED' };
      await reconcile();
      await reconcile();
      expect((await orderRow(res.body.number)).status).toBe('CANCELLED');
      expect(await stockOf('lp')).toBe(before);
      expect(await view(res.body.number)).toBe('EXPIRED');
    });

    it('marks the order paid when the paid callback never arrived', async () => {
      const res = await overdue();
      const held = await stockOf('lp');
      invoices[`inv_${res.body.number}`] = paidEvent(res, { status: 'SETTLED' });
      await reconcile();
      expect(await orderRow(res.body.number)).toMatchObject({ status: 'PAID', paidTwice: false, xenditPaidMethod: 'QR_CODE · QRIS' });
      expect(await stockOf('lp')).toBe(held);
    });

    it('keeps holding the stock while Xendit cannot say, and one bad invoice does not stop the rest', async () => {
      const lost = await overdue(30); // 404 at Xendit
      const open = await overdue(20);
      const gone = await overdue(10);
      invoices[`inv_${open.body.number}`] = { id: `inv_${open.body.number}`, external_id: open.body.number, status: 'PENDING' };
      invoices[`inv_${gone.body.number}`] = { id: `inv_${gone.body.number}`, external_id: gone.body.number, status: 'EXPIRED' };
      xenditFails = true;
      await reconcile();
      for (const r of [lost, open, gone]) expect((await orderRow(r.body.number)).status).toBe('PENDING');
      xenditFails = false;
      await reconcile();
      expect((await orderRow(lost.body.number)).status).toBe('PENDING');
      expect((await orderRow(open.body.number)).status).toBe('PENDING');
      expect((await orderRow(gone.body.number)).status).toBe('CANCELLED');
    });

    it('does not ask about orders still inside their window or paid by hand', async () => {
      await prisma.webOrder.deleteMany({ where: { lines: { some: { artist: ARTIST } } } });
      await placeLp().expect(201);
      process.env.XENDIT_WEB_CHECKOUT = 'off';
      await placeLp().expect(201);
      xenditCalls = [];
      await reconcile();
      expect(xenditCalls).toHaveLength(0);
    });
  });

  it('leaves Xendit alone when staff move an order that was already paid there', async () => {
    const res = await placeLp().expect(201);
    await callback(paidEvent(res)).expect(200);
    expect((await staffMove(res.body.number, 'SHIPPED')).status).toBe(200);
    expect(expireCalls()).toEqual([]);
  });

  it('tells the storefront whether orders are paid online and for how long items are held', async () => {
    await api().get('/api/v1/storefront/orders/options').expect(200).expect({ onlinePayment: true, shippingQuotes: false, paymentWindowMin: 60 });
    process.env.XENDIT_WEB_CHECKOUT = 'off';
    await api().get('/api/v1/storefront/orders/options').expect(200).expect({ onlinePayment: false, shippingQuotes: false, paymentWindowMin: 60 });
    process.env.XENDIT_WEB_CHECKOUT = 'on';
    delete process.env.XENDIT_SECRET_KEY;
    await api().get('/api/v1/storefront/orders/options').expect(200).expect({ onlinePayment: false, shippingQuotes: false, paymentWindowMin: 60 });
  });

  it('answers 404 for an unknown or malformed order number', async () => {
    await api().get('/api/v1/storefront/orders/MF-000000-AAAAA').expect(404);
    await api().get('/api/v1/storefront/orders/not-a-number').expect(404);
  });

  it('ignores callbacks for invoices it does not know', async () => {
    await callback({ id: 'inv_other', external_id: 'SOMETHING-ELSE', status: 'PAID' }).expect(200).expect({ handled: false });
  });
});
