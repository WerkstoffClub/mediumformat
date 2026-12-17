import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/** An order from Shopee or Tokopedia shows its buyer; the platform is the channel, never the customer. */
describe('Marketplace buyer names (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let releaseId: string;
  const EMAIL = 'mktbuyer@test.com';
  const BUYER = 'Mktbuyer Rani';
  const api = () => request(app.getHttpServer());
  const get = (path: string) => api().get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  const send = (method: 'post' | 'patch', path: string, body: object) =>
    api()[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const order = (customerName: string) => ({
    customerName, channel: 'Shopee', fulfilment: 'PICKUP', paid: true, lines: [{ releaseId, qty: 1 }],
  });

  const clean = async () => {
    await prisma.posSale.deleteMany({ where: { lines: { some: { artist: 'MKTBUYER E2E' } } } });
    await prisma.webOrder.deleteMany({ where: { lines: { some: { artist: 'MKTBUYER E2E' } } } });
    await prisma.customerProfile.deleteMany({ where: { name: { startsWith: 'Mktbuyer' } } });
    await prisma.dpCustomer.deleteMany({ where: { id: 'mktbuyer-cust' } });
    await prisma.dpInvoice.deleteMany({ where: { id: { startsWith: 'mktbuyer-' } } });
    await prisma.release.deleteMany({ where: { artist: 'MKTBUYER E2E' } });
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
      data: { artist: 'MKTBUYER E2E', title: 'One', format: 'LP', condition: 'M', priceIdr: 100_000, stock: 9 },
    })).id;
    const invoice = { date: new Date('2031-05-01'), created: new Date('2031-05-01'), amount: 100_000, paymentStatus: 'Paid' };
    await prisma.dpInvoice.createMany({
      data: [
        { id: 'mktbuyer-tt', number: 'MKTB-1', customerName: 'TikTok', tag: 'Penjualan Tiktok', ...invoice },
        { id: 'mktbuyer-untagged', number: 'MKTB-4', customerName: 'TikTok', tag: 'Normal', ...invoice },
        { id: 'mktbuyer-real', number: 'MKTB-2', customerName: 'Mktbuyer Person', tag: 'Normal', ...invoice },
        { id: 'mktbuyer-void', number: 'MKTB-3', customerName: 'Mktbuyer Person', tag: 'Normal', ...invoice, isVoid: true },
      ],
    });
  });

  afterAll(async () => { await clean(); await app.close(); });

  it('refuses a marketplace as the customer of a new order, and keeps the buyer apart from the channel', async () => {
    const refused = await send('post', '/web-orders', order('Shopee')).expect(400);
    expect(JSON.stringify(refused.body.message)).toContain('buyer');
    const made = await send('post', '/web-orders', order(BUYER)).expect(201);
    expect((await get(`/orders/${made.body.id}`).expect(200)).body).toMatchObject({ customerName: BUYER, channel: 'Shopee' });
  });

  it('refuses a marketplace as a customer record', async () => {
    await send('post', '/customers', { name: 'Tokopedia/Tiktok' }).expect(400);
  });

  it('asks the register for the buyer when a marketplace balance pays', async () => {
    const sale = (customer?: object, otherMethodName = 'Saldo Tiktok') =>
      send('post', '/pos/sales', { lines: [{ releaseId, qty: 1 }], customer, payment: { method: 'OTHER', otherMethodName } });
    await sale().expect(400);
    await sale({ name: 'TikTok' }).expect(400);
    await sale({ name: BUYER }).expect(201);
    await sale(undefined, 'Bank Transfer').expect(201);
  });

  it('never shows the DealPOS placeholder, and stores the buyer staff fill in', async () => {
    const before = (await get('/orders/mktbuyer-tt').expect(200)).body;
    expect(before).toMatchObject({ customerName: null, marketplace: true, buyerEditable: true, channel: 'Tokopedia' });

    await send('patch', '/orders/mktbuyer-tt/buyer', { name: 'Tokopedia' }).expect(400);
    await send('patch', '/orders/mktbuyer-tt/buyer', { name: '   ' }).expect(400);
    const saved = await send('patch', '/orders/mktbuyer-tt/buyer', { name: `  ${BUYER} ` }).expect(200);
    expect(saved.body).toEqual({ customerName: BUYER });

    const after = (await get('/orders/mktbuyer-tt').expect(200)).body;
    expect(after).toMatchObject({ customerName: BUYER, marketplace: false, buyerEditable: true, channel: 'Tokopedia' });
    const found = (await get(`/orders?q=${encodeURIComponent(BUYER)}`).expect(200)).body.data;
    expect(found.map((r: { id: string }) => r.id)).toContain('mktbuyer-tt');
    // The DealPOS value stays as synced: it decides the channel.
    expect((await prisma.dpInvoice.findUniqueOrThrow({ where: { id: 'mktbuyer-tt' } })).customerName).toBe('TikTok');
  });

  it('credits the order to a known customer under the marketplace, without borrowing their contact details', async () => {
    await prisma.dpCustomer.create({ data: { id: 'mktbuyer-cust', name: 'Mktbuyer Known', mobile: '0811111111' } });
    await send('patch', '/orders/mktbuyer-untagged/buyer', { name: 'Mktbuyer Known' }).expect(200);
    const row = (await get('/orders?q=MKTB-4').expect(200)).body.data[0];
    expect(row).toMatchObject({ customerName: 'Mktbuyer Known', customerMobile: null, channel: 'Tokopedia' });
    const { channels } = (await get('/customers/mktbuyer-cust').expect(200)).body;
    expect(channels).toEqual([{ tag: 'Tokopedia', orders: 1, revenue: 100_000 }]);
  });

  it('follows DealPOS again once it names the customer itself', async () => {
    await prisma.dpInvoice.update({ where: { id: 'mktbuyer-untagged' }, data: { customerName: 'Mktbuyer Budi' } });
    expect((await get('/orders/mktbuyer-untagged').expect(200)).body).toMatchObject({ customerName: 'Mktbuyer Budi', buyerEditable: false });
    expect((await get('/orders?q=MKTB-4').expect(200)).body.data[0].customerName).toBe('Mktbuyer Budi');
  });

  it('holds the same rule when an order or a sale is corrected later', async () => {
    const web = (await send('post', '/web-orders', order(BUYER)).expect(201)).body.id;
    await send('patch', `/web-orders/${web}`, { customerName: 'Shopee' }).expect(400);
    const sale = (await send('post', '/pos/sales', {
      lines: [{ releaseId, qty: 1 }], customer: { name: BUYER }, payment: { method: 'OTHER', otherMethodName: 'Saldo Tiktok' },
    }).expect(201)).body.id;
    await send('patch', `/pos/sales/${sale}`, { customer: { name: 'TikTok' } }).expect(400);
    await send('patch', `/pos/sales/${sale}`, { customer: { name: '' } }).expect(400);
    await send('patch', `/pos/sales/${sale}`, { customer: { name: 'Mktbuyer Sari' } }).expect(200);
  });

  it('keeps the buyer linked when their customer record is renamed, and refuses to delete it', async () => {
    const { id } = (await send('post', '/customers', { name: 'Mktbuyer Dewi' }).expect(201)).body;
    await send('patch', '/orders/mktbuyer-tt/buyer', { name: 'Mktbuyer Dewi' }).expect(200);
    await send('patch', `/customers/${id}`, { name: 'Mktbuyer Dewi Lestari' }).expect(200);
    expect((await get('/orders/mktbuyer-tt').expect(200)).body.customerName).toBe('Mktbuyer Dewi Lestari');
    await api().delete(`/api/v1/customers/${id}`).set('Authorization', `Bearer ${token}`).expect(400);
  });

  it('clears the buyer again, and leaves named DealPOS customers alone', async () => {
    await send('patch', '/orders/mktbuyer-tt/buyer', { name: null }).expect(200);
    expect((await get('/orders/mktbuyer-tt').expect(200)).body).toMatchObject({ customerName: null, marketplace: true });
    await send('patch', '/orders/mktbuyer-real/buyer', { name: BUYER }).expect(400);
    for (const id of ['mktbuyer-real', 'mktbuyer-void']) {
      expect((await get(`/orders/${id}`).expect(200)).body).toMatchObject({ customerName: 'Mktbuyer Person', marketplace: false, buyerEditable: false });
    }
    await send('patch', '/orders/nope/buyer', { name: BUYER }).expect(404);
  });
});
