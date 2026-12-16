import { createShippingProvider } from './shipping.provider';
import { BiteshipProvider } from './biteship.provider';

describe('createShippingProvider', () => {
  const complete = {
    SHIPPING_PROVIDER: 'biteship', BITESHIP_API_KEY: 'k', BITESHIP_ORIGIN_POSTAL: '12160', BITESHIP_COURIERS: 'jne,sicepat',
  };

  it('is off by default', () => {
    const p = createShippingProvider({});
    expect(p.configured).toBe(false);
    expect(p.id).toBe('none');
  });

  it('builds Biteship from env', () => {
    const p = createShippingProvider(complete);
    expect(p).toBeInstanceOf(BiteshipProvider);
    expect(p.id).toBe('biteship');
    expect(p.configured).toBe(true);
  });

  it('stays off when Biteship is chosen but half set up', () => {
    expect(createShippingProvider({ ...complete, BITESHIP_API_KEY: '' }).configured).toBe(false);
    expect(createShippingProvider({ ...complete, BITESHIP_ORIGIN_POSTAL: '' }).configured).toBe(false);
  });

  it('stays off for a provider name it does not know', () => {
    expect(createShippingProvider({ ...complete, SHIPPING_PROVIDER: 'carrier-pigeon' }).configured).toBe(false);
  });

  it('turns courier insurance on with BITESHIP_INSURANCE', () => {
    expect((createShippingProvider({ ...complete, BITESHIP_INSURANCE: 'on' }) as BiteshipProvider).insurance).toBe(true);
    expect((createShippingProvider(complete) as BiteshipProvider).insurance).toBe(false);
  });
});
