/** What a shipping provider (Biteship today, others later) has to offer. Checkout only ever sees these shapes. */

export interface ShippingDestination {
  /** 5-digit Indonesian postal code. */
  postalCode: string;
}

/** The whole order packed as one parcel. */
export interface ShippingParcel {
  weightG: number;
  /** Goods value, used for courier insurance. */
  valueIdr: number;
}

export interface ShippingOption {
  /** Stable id of a courier service, e.g. `jne:reg`. The browser sends it back; the price is always re-quoted on the server. */
  code: string;
  courier: string;
  service: string;
  /** Shown to the shopper, e.g. "JNE Reguler". */
  label: string;
  /** Shown to the shopper, e.g. "2 - 3 days". Empty when the provider gives none. */
  etaText: string;
  priceIdr: number;
}

export interface ShippingProvider {
  /** Stored on the order, e.g. `biteship`. */
  readonly id: string;
  /** False until the provider has what it needs (key, origin). An unconfigured provider is never asked to quote. */
  readonly configured: boolean;
  /** Empty list = no courier serves that destination. Throws ShippingProviderError when the provider itself fails. */
  quote(destination: ShippingDestination, parcel: ShippingParcel): Promise<ShippingOption[]>;
}

/** The provider could not answer (down, out of balance, bad key). Not the same as "no courier for that postal code". */
export class ShippingProviderError extends Error {}
