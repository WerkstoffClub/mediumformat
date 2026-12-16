import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/** The shop without DealPOS: native sales feed every report, and receiving a
 *  purchase order fills the shelves. Dates sit in 2031 to stay clear of other specs. */
describe('Running without DealPOS (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let releaseId: string;
  let saleId: string;
  const EMAIL = 'cutover@test.com';
  const api = () => request(app.getHttpServer());
  const get = (path: string) => api().get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  const send = (method: 'post' | 'patch', path: string, body: object) =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const release = () => prisma.release.findUniqueOrThrow({ where: { id: releaseId } });
  const RANGE = 'from=2031-03-01&to=2031-03-02';

  const clean = async () => {
    await prisma.posSale.deleteMany({ where: { customerName: 'Cutover Buyer' } });
    await prisma.webOrder.deleteMany({ where: { customerName: 'Cutover Buyer' } });
    await prisma.webOrder.deleteMany({ where: { customerName: 'Cutover Newcomer' } });
    await prisma.customerProfile.deleteMany({ where: { name: 'Cutover Newcomer' } });
    await prisma.dpInvoice.deleteMany({ where: { id: 'cutover-inv' } });
    await prisma.dpCustomer.deleteMany({ where: { id: 'cutover-cust' } });
    await prisma.purchaseOrder.deleteMany({ where: { supplierName: 'Cutover Supplier' } });
    await prisma.release.deleteMany({ where: { artist: 'CUTOVER E2E' } });
    await prisma.user.deleteMany({ where: { email: EMAIL } });
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = module.get(PrismaService);
    await clean();
    await prisma.user.create({ data: { email: EMAIL, name: 'Admin', passwordHash: await bcrypt.hash('pass', 10), role: 'ADMIN' } });
    token = (await api().post('/api/v1/auth/login').send({ email: EMAIL, password: 'pass' })).body.accessToken;
    releaseId = (await prisma.release.create({
      data: { artist: 'CUTOVER E2E', title: 'One', format: 'LP', condition: 'M', priceIdr: 200_000, costIdr: 120_000, stock: 5, genre: 'Jazz' },
    })).id;

    await prisma.dpCustomer.create({ data: { id: 'cutover-cust', name: 'Cutover Buyer' } });
    // Two lines on purpose: the chart used to count the invoice amount once per line.
    await prisma.dpInvoice.create({
      data: {
        id: 'cutover-inv', number: 'CUT-1', outlet: 'MF Store', customerName: 'Cutover Buyer', tag: 'Normal',
        date: new Date('2031-03-01T00:00:00Z'), created: new Date('2031-03-01T12:00:00Z'), amount: 300_000, paymentStatus: 'Paid',
        lines: { create: [
          { name: 'A', quantity: 1, price: 100_000, sales: 100_000, cost: 50_000 },
          { name: 'B', quantity: 1, price: 200_000, sales: 200_000, cost: 80_000 },
        ] },
        payments: { create: [{ amount: 300_000, method: 'Cash' }] },
      },
    });
    const sale = await send('post', '/pos/sales', {
      lines: [{ releaseId, qty: 2 }], customer: { name: 'Cutover Buyer' },
      discount: { kind: 'FIXED_IDR', value: 40_000 }, payment: { method: 'CASH', tenderedIdr: 400_000 },
    }).expect(201);
    saleId = sale.body.id;
    // 00:30 on 2 March in Jakarta is still 1 March in UTC.
    await prisma.posSale.update({ where: { id: saleId }, data: { paidAt: new Date('2031-03-01T17:30:00Z') } });
    const web = await prisma.webOrder.create({
      data: {
        number: 'CUT-WEB', status: 'PAID', channel: 'Shopee', customerName: 'Cutover Buyer', fulfilment: 'DELIVERY',
        subtotalIdr: 200_000, totalIdr: 200_000, createdAt: new Date('2031-03-02T05:00:00Z'),
        lines: { create: [{ releaseId, artist: 'CUTOVER E2E', title: 'One', format: 'LP', unitPriceIdr: 200_000, qty: 1 }] },
      },
    });
    await prisma.webOrder.create({
      data: { number: 'CUT-PEND', channel: 'Website', customerName: 'Cutover Buyer', fulfilment: 'PICKUP', subtotalIdr: 999, totalIdr: 999, createdAt: web.createdAt },
    });
  });

  afterAll(async () => { await clean(); await app.close(); });

  it('adds register and web sales to the finance summary, and leaves unpaid orders out', async () => {
    const { body } = await get(`/finance/summary?${RANGE}`).expect(200);
    expect(body).toMatchObject({ revenue: 860_000, orders: 3, unitsSold: 5, cogs: 490_000, grossMargin: 370_000 });
  });

  it('counts each sale once in the chart, on its Jakarta day', async () => {
    const { body } = await get(`/finance/timeseries?${RANGE}`).expect(200);
    expect(body).toEqual([
      { period: '2031-03-01', revenue: 300_000, orders: 1, cogs: 130_000, margin: 170_000 },
      { period: '2031-03-02', revenue: 560_000, orders: 2, cogs: 360_000, margin: 200_000 },
    ]);
  });

  it('splits payments, margins and channels the same way', async () => {
    const pay = (await get(`/finance/payments?${RANGE}`).expect(200)).body;
    expect(pay).toEqual([
      expect.objectContaining({ method: 'Cash', amount: 660_000, count: 2 }),
      expect.objectContaining({ method: 'Shopee order', amount: 200_000 }),
    ]);
    const byRelease = (await get(`/finance/margins?${RANGE}&groupBy=release`).expect(200)).body;
    expect(byRelease[0]).toMatchObject({ group: 'CUTOVER E2E - One', revenue: 560_000, cogs: 360_000, unitsSold: 3 });
    const byGenre = (await get(`/finance/margins?${RANGE}&groupBy=category`).expect(200)).body;
    expect(byGenre.find((r: { group: string }) => r.group === 'Jazz')).toMatchObject({ revenue: 560_000 });
    const pos = (await get(`/finance/summary?${RANGE}&tag=POS`).expect(200)).body;
    expect(pos).toMatchObject({ revenue: 660_000, orders: 2 });
    const channels = (await get('/channels-summary?from=2031-03-01&to=2031-03-02').expect(200)).body.channels;
    expect(channels.map((c: { tag: string; revenue: number }) => [c.tag, c.revenue])).toEqual([['POS', 660_000], ['Shopee', 200_000]]);
  });

  it('shows the register sale in the orders inbox, on its own page and on the customer', async () => {
    const inbox = (await get('/orders?q=Cutover&source=pos').expect(200)).body;
    expect(inbox.data).toEqual([expect.objectContaining({ id: saleId, source: 'pos', channel: 'POS', status: 'completed', amount: 360_000 })]);
    const order = (await get(`/orders/${saleId}`).expect(200)).body;
    expect(order).toMatchObject({ source: 'pos', amount: 360_000, discountTotal: 40_000, paymentStatus: 'Paid' });
    expect(order.lines[0]).toMatchObject({ quantity: 2, cost: 120_000 });
    expect(order.payments[0]).toMatchObject({ method: 'Cash', amount: 360_000 });
    const customer = (await get('/customers/cutover-cust').expect(200)).body;
    expect(customer.lifetime).toBe(300_000 + 360_000 + 200_000 + 999);
  });

  it('drops a voided sale from revenue but keeps it in the inbox as cancelled', async () => {
    await send('post', `/pos/sales/${saleId}/void`, {}).expect(200);
    expect((await get(`/finance/summary?${RANGE}`)).body.revenue).toBe(500_000);
    expect((await get('/orders?q=Cutover&source=pos')).body.data[0].status).toBe('cancelled');
  });

  it('adds an unknown buyer to Customers once, and returns stock once when cancelled twice', async () => {
    const start = (await release()).stock;
    const order = () => send('post', '/web-orders', {
      customerName: 'Cutover Newcomer', channel: 'WhatsApp', fulfilment: 'PICKUP', paid: true, lines: [{ releaseId, qty: 1 }],
    }).expect(201);
    const [a] = await Promise.all([order(), order()]);
    expect(await prisma.customerProfile.count({ where: { name: 'Cutover Newcomer' } })).toBe(1);
    const cancel = () => send('patch', `/web-orders/${a.body.id}/status`, { status: 'CANCELLED' });
    await Promise.all([cancel(), cancel()]);
    expect((await release()).stock).toBe(start - 1);
  });

  it('locks DealPOS contact details before the cutover and opens them after', async () => {
    const edit = (body: object) => send('patch', '/customers/cutover-cust', body);
    process.env.DEALPOS_CUTOVER_AT = '2100-01-01T00:00:00+07:00';
    await edit({ phone: '0812 3456 789' }).expect(400);
    process.env.DEALPOS_CUTOVER_AT = '2020-01-01T00:00:00+07:00';
    expect((await edit({ phone: '0812 3456 789' }).expect(200)).body.mobile).toBe('0812 3456 789');
    await edit({ name: 'Someone Else' }).expect(400);
    const status = (await get('/dealpos/sync/status').expect(200)).body;
    expect(status).toMatchObject({ retired: true, entities: [] });
    delete process.env.DEALPOS_CUTOVER_AT;
  });

  it('books received goods into stock once, with their cost, and takes back a correction', async () => {
    const start = (await release()).stock;
    const po = (await send('post', '/purchase-orders', {
      supplierName: 'Cutover Supplier', lines: [{ description: 'One', releaseId, qtyOrdered: 10, unitCostIdr: 130_000 }],
    }).expect(201)).body;
    const receive = (qtyReceived: number) =>
      send('post', `/purchase-orders/${po.id}/receive`, { lines: [{ id: po.lines[0].id, qtyReceived }] });

    expect((await receive(4).expect(200)).body.status).toBe('PARTIAL');
    expect(await release()).toMatchObject({ stock: start + 4, costIdr: 130_000 });
    // A screen opened before that delivery still shows 0 received.
    await send('post', `/purchase-orders/${po.id}/receive`, { lines: [{ id: po.lines[0].id, qtyReceived: 6, expectedReceived: 0 }] }).expect(409);
    expect((await release()).stock).toBe(start + 4);
    // The same delivery confirmed twice at once.
    await Promise.all([receive(10), receive(10)]);
    expect((await release()).stock).toBe(start + 10);
    await receive(9).expect(200);
    expect((await release()).stock).toBe(start + 9);

    await send('patch', `/purchase-orders/${po.id}`, { lines: [{ description: 'One', releaseId, qtyOrdered: 10, unitCostIdr: 1 }] }).expect(400);
    await prisma.release.update({ where: { id: releaseId }, data: { stock: 2 } });
    await receive(0).expect(409);
    expect((await release()).stock).toBe(2);
  });
});
