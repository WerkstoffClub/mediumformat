import axios from 'axios';
import { ShippingDestination, ShippingOption, ShippingParcel, ShippingProvider, ShippingProviderError } from './shipping.types';

/**
 * Biteship rates by postal code (https://biteship.com/en/docs/api/rates/retrieve).
 * Medium accuracy: a postal code can span two districts, so a price can differ a little from the courier's own.
 */

export interface BiteshipConfig {
  apiKey?: string;
  /** Pickup postal code of the store. */
  originPostalCode?: string;
  /** Comma-separated Biteship courier codes, e.g. `jne,sicepat`. */
  couriers?: string;
  /** Ask couriers for an insured price (the goods value is the insured amount). */
  insurance?: boolean;
  baseUrl?: string;
  timeoutMs?: number;
}

/** Biteship answers with these when the route simply has no courier: that is "no options", not a failure. */
const NO_COURIER_CODES = new Set([40001010, 40001001]);

interface BiteshipPricing {
  courier_name?: unknown; courier_code?: unknown; courier_service_name?: unknown; courier_service_code?: unknown;
  duration?: unknown; price?: unknown;
}

export class BiteshipProvider implements ShippingProvider {
  readonly id = 'biteship';
  readonly insurance: boolean;
  private readonly apiKey: string;
  private readonly origin: string;
  private readonly couriers: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(cfg: BiteshipConfig) {
    this.apiKey = cfg.apiKey?.trim() ?? '';
    this.origin = cfg.originPostalCode?.trim() ?? '';
    this.couriers = cfg.couriers?.trim() ?? '';
    this.insurance = cfg.insurance ?? false;
    this.baseUrl = cfg.baseUrl ?? 'https://api.biteship.com';
    this.timeoutMs = cfg.timeoutMs ?? 8000;
  }

  get configured(): boolean {
    return !!this.apiKey && /^\d{5}$/.test(this.origin) && !!this.couriers;
  }

  async quote(destination: ShippingDestination, parcel: ShippingParcel): Promise<ShippingOption[]> {
    const body = {
      origin_postal_code: Number(this.origin),
      destination_postal_code: Number(destination.postalCode),
      couriers: this.couriers,
      ...(this.insurance ? { courier_insurance: parcel.valueIdr } : {}),
      items: [{ name: 'Music order', value: parcel.valueIdr, weight: parcel.weightG, quantity: 1 }],
    };
    let res;
    try {
      res = await axios.post(`${this.baseUrl}/v1/rates/couriers`, body, {
        headers: { authorization: this.apiKey },
        timeout: this.timeoutMs,
        validateStatus: () => true,
      });
    } catch (err) {
      throw new ShippingProviderError(`Biteship could not be reached: ${err instanceof Error ? err.message : err}`);
    }
    const data = (res.data ?? {}) as { success?: boolean; error?: unknown; code?: unknown; pricing?: unknown };
    if (res.status >= 200 && res.status < 300 && Array.isArray(data.pricing)) return data.pricing.flatMap(p => this.toOption(p));
    if (typeof data.code === 'number' && NO_COURIER_CODES.has(data.code)) return [];
    throw new ShippingProviderError(`Biteship rates failed (HTTP ${res.status}, code ${data.code ?? 'none'}): ${typeof data.error === 'string' ? data.error : 'no message'}`);
  }

  private toOption(p: BiteshipPricing): ShippingOption[] {
    const price = p.price;
    if (typeof price !== 'number' || !Number.isInteger(price) || price <= 0) return [];
    const courier = String(p.courier_code ?? '');
    const service = String(p.courier_service_code ?? '');
    if (!courier || !service) return [];
    const label = [p.courier_name, p.courier_service_name].filter(v => typeof v === 'string' && v).join(' ') || `${courier} ${service}`;
    return [{ code: `${courier}:${service}`, courier, service, label, etaText: typeof p.duration === 'string' ? p.duration : '', priceIdr: price }];
  }
}
