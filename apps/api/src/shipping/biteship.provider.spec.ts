import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { BiteshipProvider } from './biteship.provider';
import { ShippingProviderError } from './shipping.types';

/** The adapter talks real HTTP to a local stand-in for api.biteship.com. */
describe('BiteshipProvider', () => {
  let server: http.Server;
  let baseUrl: string;
  let calls: Array<{ method?: string; url?: string; authorization?: string; body: any }>;
  let reply: { status: number; body: unknown };

  const pricing = (over: Record<string, unknown>) => ({
    company: 'jne', courier_name: 'JNE', courier_code: 'jne', courier_service_name: 'Reguler', courier_service_code: 'reg',
    duration: '2 - 3 days', price: 18_000, ...over,
  });
  const ok = (...rows: unknown[]) => ({ status: 200, body: { success: true, object: 'courier_pricing', pricing: rows } });

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', c => (raw += c));
      req.on('end', () => {
        calls.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
        res.writeHead(reply.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>(r => server.close(() => r())));
  beforeEach(() => { calls = []; reply = ok(pricing({})); });

  const make = (over: Record<string, unknown> = {}) =>
    new BiteshipProvider({ apiKey: 'biteship_test.key', originPostalCode: '12160', couriers: 'jne,sicepat', baseUrl, ...over });
  const parcel = { weightG: 690, valueIdr: 875_000 };

  it('asks for rates by postal code with the key as given and one parcel item', async () => {
    await make().quote({ postalCode: '40111' }, parcel);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('/v1/rates/couriers');
    expect(calls[0].authorization).toBe('biteship_test.key');
    expect(calls[0].body).toEqual({
      origin_postal_code: 12160,
      destination_postal_code: 40111,
      couriers: 'jne,sicepat',
      items: [{ name: 'Music order', value: 875_000, weight: 690, quantity: 1 }],
    });
  });

  it('turns each priced courier service into an option', async () => {
    reply = ok(
      pricing({}),
      pricing({ company: 'sicepat', courier_name: 'SiCepat', courier_code: 'sicepat', courier_service_name: 'Besok Sampai Tujuan', courier_service_code: 'best', duration: '1 days', price: 45_000 }),
    );
    expect(await make().quote({ postalCode: '40111' }, parcel)).toEqual([
      { code: 'jne:reg', courier: 'jne', service: 'reg', label: 'JNE Reguler', etaText: '2 - 3 days', priceIdr: 18_000 },
      { code: 'sicepat:best', courier: 'sicepat', service: 'best', label: 'SiCepat Besok Sampai Tujuan', etaText: '1 days', priceIdr: 45_000 },
    ]);
  });

  it('skips entries without a usable price', async () => {
    reply = ok(pricing({ price: 0 }), pricing({ courier_service_code: 'yes', price: 'n/a' }), pricing({ courier_service_code: 'oke', price: 17_000 }));
    const options = await make().quote({ postalCode: '40111' }, parcel);
    expect(options.map(o => o.code)).toEqual(['jne:oke']);
  });

  it('sends the goods value as courier insurance only when switched on', async () => {
    await make({ insurance: true }).quote({ postalCode: '40111' }, parcel);
    expect(calls[0].body.courier_insurance).toBe(875_000);
    await make().quote({ postalCode: '40111' }, parcel);
    expect(calls[1].body).not.toHaveProperty('courier_insurance');
  });

  it.each([
    [40001010, 'No courier available for requested location.'],
    [40001001, 'Failed due to invalid or not available postal code.'],
  ])('answers with no options when Biteship says %i', async (code, error) => {
    reply = { status: 400, body: { success: false, error, code } };
    expect(await make().quote({ postalCode: '99999' }, parcel)).toEqual([]);
  });

  it('fails loudly when the account is out of balance', async () => {
    reply = { status: 400, body: { success: false, error: 'Please top up your balance.', code: 40200000 } };
    await expect(make().quote({ postalCode: '40111' }, parcel)).rejects.toThrow(ShippingProviderError);
    await expect(make().quote({ postalCode: '40111' }, parcel)).rejects.toThrow(/top up your balance/);
  });

  it('fails loudly on a rejected key', async () => {
    reply = { status: 401, body: { success: false, error: 'Invalid API key', code: 40000000 } };
    await expect(make().quote({ postalCode: '40111' }, parcel)).rejects.toThrow(/Invalid API key/);
  });

  it('fails loudly when Biteship cannot be reached', async () => {
    await expect(make({ baseUrl: 'http://127.0.0.1:1' }).quote({ postalCode: '40111' }, parcel)).rejects.toThrow(ShippingProviderError);
  });

  it('is configured only with a key, an origin postal code and couriers', () => {
    expect(make().configured).toBe(true);
    expect(make({ apiKey: '' }).configured).toBe(false);
    expect(make({ originPostalCode: 'Jakarta' }).configured).toBe(false);
    expect(make({ couriers: '' }).configured).toBe(false);
  });
});
