/** Marketplaces this module reads. TOKOPEDIA goes through the TikTok Shop API,
 *  so its orders include those placed on TikTok Shop; both sell the same stock. */
export const CHANNELS = ['TOKOPEDIA', 'SHOPEE'] as const;
export type Channel = (typeof CHANNELS)[number];

/** One sellable SKU on a marketplace. */
export interface ChannelListing {
  productId: string;
  skuId: string;
  sellerSku: string | null;
  title: string;
  stock: number;
}

export interface ChannelOrderLine { sellerSku: string | null; title: string; qty: number }
export interface ChannelOrder { id: string; status: string; createdAt: Date; lines: ChannelOrderLine[] }

/** What a marketplace client can do. Reading only: there is deliberately no way
 *  to change a shop until the dry run has been checked against real listings. */
export interface ChannelReader {
  listings(): Promise<ChannelListing[]>;
  orders(since: Date, until: Date): Promise<ChannelOrder[]>;
}
