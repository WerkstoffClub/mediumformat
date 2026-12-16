import { BadGatewayException, ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { packagingG, parcelFor, parseWeightTable } from './shipping.parcel';
import { createShippingProvider } from './shipping.provider';
import { ShippingQuoter } from './shipping.quoter';
import { ShippingOption, ShippingProviderError } from './shipping.types';

const UNAVAILABLE = 'Delivery prices are unavailable right now. Please try again in a moment, or choose pick up in store.';

/** Courier prices for a cart. The provider comes from env (SHIPPING_PROVIDER); nothing here is Biteship-specific. */
@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);
  private readonly quoter = new ShippingQuoter();

  constructor(private prisma: PrismaService) {}

  private provider() {
    return createShippingProvider(process.env);
  }

  /** True when delivery can be priced at checkout. */
  get enabled(): boolean {
    return this.provider().configured;
  }

  /** Options for this cart to this postal code. Empty when no courier serves it or shipping is not set up. */
  async quote(postalCode: string, lines: Array<{ releaseId: string; qty: number }>): Promise<ShippingOption[]> {
    const provider = this.provider();
    if (!provider.configured) return [];

    const qtyById = new Map<string, number>();
    for (const l of lines) qtyById.set(l.releaseId, (qtyById.get(l.releaseId) ?? 0) + l.qty);
    const releases = await this.prisma.release.findMany({
      where: { id: { in: [...qtyById.keys()] } },
      select: { id: true, format: true, priceIdr: true, weightG: true },
    });
    const byId = new Map(releases.map(r => [r.id, r]));
    const parcelLines = [];
    for (const [id, qty] of qtyById) {
      const r = byId.get(id);
      if (!r) throw new ConflictException('An item in your cart is no longer available.');
      parcelLines.push({ format: r.format, qty, priceIdr: r.priceIdr, weightG: r.weightG });
    }

    const parcel = parcelFor(parcelLines, parseWeightTable(process.env.SHIPPING_WEIGHT_G), packagingG(process.env));
    if (!parcel.ok) {
      this.logger.error(`Cannot price delivery: no weight for ${parcel.missingFormats.join(', ')}. Set SHIPPING_WEIGHT_G or the weight on the release.`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    try {
      return await this.quoter.quote(provider, { postalCode }, parcel.parcel);
    } catch (err) {
      if (!(err instanceof ShippingProviderError)) throw err;
      this.logger.error(err.message);
      throw new BadGatewayException(UNAVAILABLE);
    }
  }

  /** Price of the courier the shopper picked, quoted again here. The browser's price is never used. */
  async resolve(code: string, postalCode: string, lines: Array<{ releaseId: string; qty: number }>) {
    const options = await this.quote(postalCode, lines);
    const option = options.find(o => o.code === code);
    if (!option) throw new ConflictException('Delivery options changed. Please choose a courier again.');
    return { providerId: this.provider().id, option };
  }
}
