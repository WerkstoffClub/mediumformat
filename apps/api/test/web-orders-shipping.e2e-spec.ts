import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/** Delivery priced by Biteship at checkout and paid through Xendit, against a real database and local stand-ins for both APIs. */
describe('Web checkout with shipping (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let xendit: http.Server;
  let biteship: http.Server;
  let xenditCalls: Array<{ url: string; body: Record<string, any> }> = [];
  let biteshipCalls: Array<{ url: string; authorization?: string; body: Record<string, any> }> = [];
  let biteshipReply: { status: number; body: unknown };
  let ip = 0;
  const ARTIST = 'WEB SHIP E2E';
  const rel: Record<string, string> = {};

  const api = () => ({
    post: (path: string) => request(app.getHttpServer()).post(path).set('X-Forwarded-For', `10.8.0.${++ip}`),
    get: (path: string) => request(app.getHttpServer()).get(path).set('X-Forwarded-For', `10.8.0.${++ip}`),
  });
  const stockOf = async (key: string) => (await prisma.release.findUniqueOrThrow({ where: { id: rel[key] } })).stock;
  const orderRow = (number: string) => prisma.webOrder.findUniqueOrThrow({ where: { number } });
  const ordersSince = (t0: Date) => prisma.webOrder.findMany({ where: { createdAt: { gte: t0 }, lines: { some: { artist: ARTIST } } } });

  const REG = { company: 'jne', courier_name: 'JNE', courier_code: 'jne', courier_service_name: 'Reguler', courier_service_code: 'reg', duration: '2 - 3 days', price: 18_000 };
  const YES = { ...REG, courier_service_name: 'YES', courier_service_code: 'yes', duration: '1 day', price: 42_000 };
  const rates = (...rows: unknown[]) => ({ status: 200, body: { success: true, pricing: rows } });

  const customer = { customerName: 'Rina Pelanggan', email: 'rina@example.com', phone: '0812 3456 7890' };
  const delivery = { fulfilment: 'DELIVERY', address: 'Jl. Dago No. 10', city: 'Bandung', postalCode: '40111' };
  const lp = (qty = 1) => [{ releaseId: rel.lp, qty }];
  const quote = (body: Record<string, unknown>) => api().post('/api/v1/storefront/shipping/quotes').send(body);
  const place = (extra: Record<string, unknown>, lines = lp()) =>
    api().post('/api/v1/storefront/orders').send({ ...customer, lines, ...extra });

  beforeAll(async () => {
    xendit = http.createServer((req, res) => {
      let raw = '';
      req.on('data', c => (raw += c));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : {};
        xenditCalls.push({ url: req.url ?? '', body });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: `inv_${body.external_id}`, external_id: body.external_id, status: 'PENDING',
          invoice_url: `https://checkout.xendit.test/${body.external_id}`,
          expiry_date: new Date(Date.now() + Number(body.invoice_duration ?? 900) * 1000).toISOString(),
        }));
      });
    });
    biteship = http.createServer((req, res) => {
      let raw = '';
      req.on('data', c => (raw += c));
      req.on('end', () => {
        biteshipCalls.push({ url: req.url ?? '', authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : {} });
        res.writeHead(biteshipReply.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(biteshipReply.body));
      });
    });
    await Promise.all([xendit, biteship].map(s => new Promise<void>(r => s.listen(0, '127.0.0.1', r))));
    process.env.XENDIT_API_URL = `http://127.0.0.1:${(xendit.address() as AddressInfo).port}`;
    process.env.XENDIT_SECRET_KEY = 'xnd_development_test';
    process.env.XENDIT_CALLBACK_TOKEN = 'cb-token-for-tests';
    process.env.XENDIT_WEB_CHECKOUT = 'on';
    process.env.STOREFRONT_URL = 'https://shop.test';
    process.env.BITESHIP_API_URL = `http://127.0.0.1:${(biteship.address() as AddressInfo).port}`;

    const module: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', 1);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = module.get(PrismaService);

    await cleanup();
    // Test weights only: LP 300 g, CD 120 g. The shop's real weights are not known yet. No CASSETTE weight on purpose.
    for (const [key, format, priceIdr, stock, weightG] of [
      ['lp', 'LP', 485_000, 50, null], ['cd', 'CD', 195_000, 50, null], ['tape', 'CASSETTE', 120_000, 50, null], ['heavy', 'LP', 600_000, 50, 800],
    ] as const) {
      const r = await prisma.release.create({ data: { artist: ARTIST, title: key, format, condition: 'M', priceIdr, stock, ...(weightG ? { weightG } : {}) } });
      rel[key] = r.id;
    }
    await prisma.voucher.create({ data: { code: 'SHIP10', kind: 'PERCENT', value: 10, usageLimit: 5 } });
  });

  async function cleanup() {
    await prisma.webOrder.deleteMany({ where: { lines: { some: { artist: ARTIST } } } });
    await prisma.release.deleteMany({ where: { artist: ARTIST } });
    await prisma.voucher.deleteMany({ where: { code: 'SHIP10' } });
  }

  afterAll(async () => {
    await cleanup();
    await app.close();
    await Promise.all([xendit, biteship].map(s => new Promise(r => s.close(r))));
  });

  beforeEach(() => {
    xenditCalls = []; biteshipCalls = []; biteshipReply = rates(REG, YES);
    Object.assign(process.env, {
      XENDIT_WEB_CHECKOUT: 'on', SHIPPING_PROVIDER: 'biteship', BITESHIP_API_KEY: 'biteship_test.key',
      BITESHIP_ORIGIN_POSTAL: '12160', BITESHIP_COURIERS: 'jne,sicepat',
      SHIPPING_WEIGHT_G: '{"LP":300,"CD":120}', SHIPPING_PACKAGING_G: '150',
    });
  });

  describe('quotes', () => {
    it('asks Biteship for the packed weight and answers with the courier options', async () => {
      const res = await quote({ postalCode: '40111', lines: [{ releaseId: rel.lp, qty: 1 }, { releaseId: rel.cd, qty: 2 }] }).expect(201);
      expect(res.body.options).toEqual([
        { code: 'jne:reg', courier: 'jne', service: 'reg', label: 'JNE Reguler', etaText: '2 - 3 days', priceIdr: 18_000 },
        { code: 'jne:yes', courier: 'jne', service: 'yes', label: 'JNE YES', etaText: '1 day', priceIdr: 42_000 },
      ]);
      expect(biteshipCalls).toHaveLength(1);
      expect(biteshipCalls[0].url).toBe('/v1/rates/couriers');
      expect(biteshipCalls[0].authorization).toBe('biteship_test.key');
      expect(biteshipCalls[0].body).toMatchObject({
        origin_postal_code: 12160, destination_postal_code: 40111, couriers: 'jne,sicepat',
        items: [{ weight: 300 + 2 * 120 + 150, value: 485_000 + 2 * 195_000, quantity: 1 }],
      });
    });

    it('uses the weight set on a release over the format table', async () => {
      await quote({ postalCode: '40111', lines: [{ releaseId: rel.heavy, qty: 1 }] }).expect(201);
      expect(biteshipCalls[0].body.items[0].weight).toBe(800 + 150);
    });

    it('does not ask Biteship twice for the same cart and postal code', async () => {
      await quote({ postalCode: '40122', lines: lp() }).expect(201);
      await quote({ postalCode: '40122', lines: lp() }).expect(201);
      expect(biteshipCalls).toHaveLength(1);
    });

    it('charges the full courier price inside Jakarta too, however big the order: delivery is always paid by the shopper', async () => {
      const big = await quote({ postalCode: '12160', lines: lp(2) }).expect(201);
      expect(big.body.options.map((o: any) => [o.code, o.priceIdr])).toEqual([['jne:reg', 18_000], ['jne:yes', 42_000]]);
      expect(big.body.options.some((o: any) => 'free' in o)).toBe(false);
      const small = await quote({ postalCode: '12161', lines: [{ releaseId: rel.cd, qty: 1 }] }).expect(201);
      expect(small.body.options.map((o: any) => o.priceIdr)).toEqual([18_000, 42_000]);
      const far = await quote({ postalCode: '40123', lines: lp(3) }).expect(201);
      expect(far.body.options.map((o: any) => o.priceIdr)).toEqual([18_000, 42_000]);
    });

    it('answers with no options when no courier serves the postal code', async () => {
      biteshipReply = { status: 400, body: { success: false, error: 'No courier available for requested location.', code: 40001010 } };
      const res = await quote({ postalCode: '99999', lines: lp() }).expect(201);
      expect(res.body.options).toEqual([]);
    });

    it('says delivery quotes are unavailable when Biteship fails', async () => {
      biteshipReply = { status: 400, body: { success: false, error: 'Please top up your balance.', code: 40200000 } };
      const res = await quote({ postalCode: '40133', lines: lp() }).expect(502);
      expect(res.body.message).toMatch(/Delivery prices are unavailable right now/);
      expect(JSON.stringify(res.body)).not.toMatch(/balance|biteship/i);
    });

    it('stops with a clear message when a format has no weight, instead of guessing', async () => {
      const res = await quote({ postalCode: '40144', lines: [{ releaseId: rel.tape, qty: 1 }] }).expect(503);
      expect(res.body.message).toMatch(/Delivery prices are unavailable right now/);
      expect(biteshipCalls).toHaveLength(0);
    });

    it('rejects a postal code that is not 5 digits, and an unknown item', async () => {
      await quote({ postalCode: '4011', lines: lp() }).expect(400);
      await quote({ postalCode: '40111', lines: [{ releaseId: 'nope', qty: 1 }] }).expect(409);
    });

    it('offers no quotes when shipping is not set up', async () => {
      delete process.env.SHIPPING_PROVIDER;
      const res = await quote({ postalCode: '40111', lines: lp() }).expect(201);
      expect(res.body.options).toEqual([]);
      expect(biteshipCalls).toHaveLength(0);
    });
  });

  describe('options', () => {
    it('tells the storefront whether courier prices are on', async () => {
      expect((await api().get('/api/v1/storefront/orders/options').expect(200)).body).toMatchObject({ onlinePayment: true, shippingQuotes: true });
      delete process.env.SHIPPING_PROVIDER;
      expect((await api().get('/api/v1/storefront/orders/options').expect(200)).body).toMatchObject({ onlinePayment: true, shippingQuotes: false });
    });
  });

  describe('orders', () => {
    it('adds the courier price to the total and to the Xendit invoice, and keeps what was chosen', async () => {
      const res = await place({ ...delivery, shippingCode: 'jne:reg' }).expect(201);
      expect(res.body).toMatchObject({ subtotalIdr: 485_000, shippingIdr: 18_000, shippingLabel: 'JNE Reguler', totalIdr: 503_000 });
      expect(xenditCalls).toHaveLength(1);
      expect(xenditCalls[0].body.amount).toBe(503_000);
      expect(await orderRow(res.body.number)).toMatchObject({ shippingIdr: 18_000, shippingProvider: 'biteship', shippingCode: 'jne:reg', shippingLabel: 'JNE Reguler', totalIdr: 503_000 });
    });

    it('takes the voucher off the items only, not off the shipping', async () => {
      const res = await place({ ...delivery, shippingCode: 'jne:yes', voucherCode: 'ship10' }).expect(201);
      expect(res.body).toMatchObject({ discountIdr: 48_500, shippingIdr: 42_000, totalIdr: 485_000 - 48_500 + 42_000 });
      expect(xenditCalls[0].body.amount).toBe(478_500);
    });

    it('charges delivery on a big Jakarta order too', async () => {
      const res = await place({ ...delivery, postalCode: '12160', city: 'Jakarta Selatan', shippingCode: 'jne:reg' }, lp(2)).expect(201);
      expect(res.body).toMatchObject({ subtotalIdr: 970_000, shippingIdr: 18_000, totalIdr: 988_000 });
      expect(xenditCalls[0].body.amount).toBe(988_000);
    });

    it('uses its own quote, never a price from the browser', async () => {
      const t0 = new Date();
      const stock = await stockOf('lp');
      await place({ ...delivery, shippingCode: 'jne:reg', shippingIdr: 1 }).expect(400);
      expect(await ordersSince(t0)).toHaveLength(0);
      expect(await stockOf('lp')).toBe(stock);
    });

    it('refuses a courier that is no longer offered and places nothing', async () => {
      const t0 = new Date();
      const stock = await stockOf('lp');
      const res = await place({ ...delivery, postalCode: '40155', shippingCode: 'sicepat:gone' }).expect(409);
      expect(res.body.message).toMatch(/Delivery options changed/);
      expect(await ordersSince(t0)).toHaveLength(0);
      expect(await stockOf('lp')).toBe(stock);
      expect(xenditCalls).toHaveLength(0);
    });

    it('needs a 5-digit postal code and a courier for delivery', async () => {
      await place({ ...delivery, postalCode: undefined, shippingCode: 'jne:reg' }).expect(400);
      await place({ ...delivery, postalCode: '4011', shippingCode: 'jne:reg' }).expect(400);
      await place({ ...delivery }).expect(400);
    });

    it('places nothing when Biteship fails at order time', async () => {
      const t0 = new Date();
      const stock = await stockOf('lp');
      biteshipReply = { status: 500, body: { success: false, error: 'boom', code: 50000000 } };
      await place({ ...delivery, postalCode: '40166', shippingCode: 'jne:reg' }).expect(502);
      expect(await ordersSince(t0)).toHaveLength(0);
      expect(await stockOf('lp')).toBe(stock);
    });

    it('does not quote or charge shipping for pickup', async () => {
      const res = await place({ fulfilment: 'PICKUP' }).expect(201);
      expect(res.body).toMatchObject({ shippingIdr: 0, totalIdr: 485_000 });
      expect(biteshipCalls).toHaveLength(0);
      expect(xenditCalls[0].body.amount).toBe(485_000);
    });

    it('keeps delivery orders manual (no invoice) while shipping is not set up, as before', async () => {
      delete process.env.SHIPPING_PROVIDER;
      const res = await place({ ...delivery }).expect(201);
      expect(res.body).toMatchObject({ shippingIdr: 0, totalIdr: 485_000 });
      expect(res.body.paymentUrl).toBeUndefined();
      expect(xenditCalls).toHaveLength(0);
    });

    it('shows the delivery line on the public order status, without personal data', async () => {
      const placed = await place({ ...delivery, shippingCode: 'jne:reg' }).expect(201);
      const res = await api().get(`/api/v1/storefront/orders/${placed.body.number}`).expect(200);
      expect(res.body).toMatchObject({ shippingIdr: 18_000, shippingLabel: 'JNE Reguler', totalIdr: 503_000 });
      expect(JSON.stringify(res.body)).not.toMatch(/Rina|rina@|Dago|40111/);
    });
  });
});
