import { ShippingQuoter } from './shipping.quoter';
import { ShippingProvider, ShippingProviderError, ShippingOption } from './shipping.types';

/** A real (if tiny) provider that records how often it was asked. */
class FakeProvider implements ShippingProvider {
  readonly id = 'fake';
  readonly configured = true;
  calls = 0;
  failNext = false;
  options: ShippingOption[] = [
    { code: 'jne:reg', courier: 'jne', service: 'reg', label: 'JNE Reguler', etaText: '2 - 3 days', priceIdr: 18_000 },
    { code: 'jne:yes', courier: 'jne', service: 'yes', label: 'JNE YES', etaText: '1 day', priceIdr: 42_000 },
  ];
  async quote(): Promise<ShippingOption[]> {
    this.calls++;
    if (this.failNext) { this.failNext = false; throw new ShippingProviderError('down'); }
    return this.options.map(o => ({ ...o }));
  }
}

describe('ShippingQuoter', () => {
  const dest = { postalCode: '40111' };
  const parcel = { weightG: 690, valueIdr: 400_000 };
  let clock = 0;
  let provider: FakeProvider;
  let quoter: ShippingQuoter;

  beforeEach(() => {
    clock = 1_000_000;
    provider = new FakeProvider();
    quoter = new ShippingQuoter({ ttlMs: 10 * 60_000, maxEntries: 3, now: () => clock });
  });

  it('returns the provider options', async () => {
    const options = await quoter.quote(provider, dest, parcel);
    expect(options.map(o => [o.code, o.priceIdr])).toEqual([['jne:reg', 18_000], ['jne:yes', 42_000]]);
  });

  it('asks the provider once for the same route, weight and value inside the cache window', async () => {
    await quoter.quote(provider, dest, parcel);
    await quoter.quote(provider, dest, parcel);
    expect(provider.calls).toBe(1);
  });

  it('asks again after the cache window', async () => {
    await quoter.quote(provider, dest, parcel);
    clock += 10 * 60_000 + 1;
    await quoter.quote(provider, dest, parcel);
    expect(provider.calls).toBe(2);
  });

  it('asks again for a different postal code or weight', async () => {
    await quoter.quote(provider, dest, parcel);
    await quoter.quote(provider, { postalCode: '60111' }, parcel);
    await quoter.quote(provider, dest, { ...parcel, weightG: 1000 });
    expect(provider.calls).toBe(3);
  });

  it('does not cache a failure', async () => {
    provider.failNext = true;
    await expect(quoter.quote(provider, dest, parcel)).rejects.toThrow(ShippingProviderError);
    await expect(quoter.quote(provider, dest, parcel)).resolves.toHaveLength(2);
    expect(provider.calls).toBe(2);
  });

  it('keeps no more than maxEntries routes in memory', async () => {
    for (const postalCode of ['40111', '40112', '40113', '40114']) {
      await quoter.quote(provider, { postalCode }, parcel);
    }
    expect(provider.calls).toBe(4);
    await quoter.quote(provider, { postalCode: '40111' }, parcel); // oldest was dropped
    expect(provider.calls).toBe(5);
    await quoter.quote(provider, { postalCode: '40114' }, parcel); // newest is still cached
    expect(provider.calls).toBe(5);
  });
});
