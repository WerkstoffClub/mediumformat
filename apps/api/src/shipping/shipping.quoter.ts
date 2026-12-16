import { ShippingDestination, ShippingOption, ShippingParcel, ShippingProvider } from './shipping.types';

interface QuoterOptions {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

/**
 * Asks the provider and remembers the answer for a few minutes per route, weight and value,
 * so a shopper clicking around (and the re-quote at order time) does not pay for the same rate twice.
 * Prices are the courier's own: storefront delivery is always paid by the shopper.
 */
export class ShippingQuoter {
  private readonly cache = new Map<string, { at: number; options: ShippingOption[] }>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(opts: QuoterOptions = {}) {
    this.ttlMs = opts.ttlMs ?? 10 * 60_000;
    this.maxEntries = opts.maxEntries ?? 500;
    this.now = opts.now ?? Date.now;
  }

  async quote(
    provider: ShippingProvider,
    destination: ShippingDestination,
    parcel: ShippingParcel,
  ): Promise<ShippingOption[]> {
    const key = [provider.id, destination.postalCode, parcel.weightG, parcel.valueIdr].join('|');
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < this.ttlMs) return hit.options;
    const options = await provider.quote(destination, parcel); // a failure throws before anything is cached
    this.cache.delete(key);
    this.cache.set(key, { at: this.now(), options });
    while (this.cache.size > this.maxEntries) this.cache.delete(this.cache.keys().next().value as string);
    return options;
  }
}
