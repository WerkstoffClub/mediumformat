import { ValidateBy } from 'class-validator';
import { isMarketplaceName } from '../dealpos-channels';

export const BUYER_NAME_MESSAGE = "Enter the buyer's own name, not the marketplace.";

/** Customer names are people: refuses "Shopee", "Tokopedia/Tiktok" and the like. */
export const NotMarketplaceName = () =>
  ValidateBy({
    name: 'notMarketplaceName',
    validator: {
      validate: (v: unknown) => typeof v !== 'string' || !isMarketplaceName(v),
      defaultMessage: () => BUYER_NAME_MESSAGE,
    },
  });
