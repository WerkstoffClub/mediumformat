import { BiteshipProvider } from './biteship.provider';
import { ShippingProvider } from './shipping.types';

/** What checkout falls back to: no quotes, delivery is confirmed by staff as before. */
export class NoShipping implements ShippingProvider {
  readonly id = 'none';
  readonly configured = false;
  async quote(): Promise<never[]> { return []; }
}

/**
 * Picks the shipping provider from env. Adding a provider later = one adapter plus one case here;
 * checkout, orders and Xendit do not change.
 *   SHIPPING_PROVIDER = biteship | none (default none)
 */
export function createShippingProvider(env: Record<string, string | undefined>): ShippingProvider {
  switch (env.SHIPPING_PROVIDER?.trim().toLowerCase()) {
    case 'biteship': {
      const biteship = new BiteshipProvider({
        apiKey: env.BITESHIP_API_KEY,
        originPostalCode: env.BITESHIP_ORIGIN_POSTAL,
        couriers: env.BITESHIP_COURIERS,
        baseUrl: env.BITESHIP_API_URL || undefined,
        insurance: ['1', 'true', 'on', 'yes'].includes(env.BITESHIP_INSURANCE?.trim().toLowerCase() ?? ''),
      });
      return biteship.configured ? biteship : new NoShipping();
    }
    default:
      return new NoShipping();
  }
}
