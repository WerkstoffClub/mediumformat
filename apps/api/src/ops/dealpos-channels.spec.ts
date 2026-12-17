import { invoiceChannel, isMarketplaceMethod, isMarketplaceName, placeholderChannel, tagChannel } from './dealpos-channels';

describe('DealPOS channel remap', () => {
  it('treats marketplace placeholder customers as channels, not people', () => {
    expect(placeholderChannel('TikTok')).toBe('Tokopedia');
    expect(placeholderChannel('  shopee ')).toBe('Shopee');
    expect(placeholderChannel('Rani Wijaya')).toBeNull();
    expect(placeholderChannel(null)).toBeNull();
  });

  it('normalises invoice tags', () => {
    expect(tagChannel('Penjualan Tiktok')).toBe('Tokopedia');
    expect(tagChannel('Penjualan Shopee')).toBe('Shopee');
    expect(tagChannel('Normal')).toBe('POS');
    expect(tagChannel('Penjualan Web')).toBe('Website');
    expect(tagChannel('Penjualan Instagram')).toBe('Instagram');
    expect(tagChannel(null)).toBeNull();
  });

  it('lets the placeholder customer win over the tag', () => {
    expect(invoiceChannel('TikTok', 'Normal')).toBe('Tokopedia');
    expect(invoiceChannel('Rani Wijaya', 'Penjualan Web')).toBe('Website');
    expect(invoiceChannel(null, null)).toBe('Direct');
  });
});

describe('Marketplace names are not buyers', () => {
  it.each(['Shopee', ' TIKTOK ', 'Tik Tok', 'Tokopedia/Tiktok', 'TikTok Shop', 'Tokopedia buyer', 'Pembeli Shopee', 'shopee-1', 'Order Tokopedia #12',
    'TikTok Shop by Tokopedia', 'Penjualan Tiktok', 'Saldo Tiktok', 'Tik-Tok', 'shopee_buyer', 'Tokped', 'Shopee Indonesia', 'Tokopedia dan Tiktok'])(
    'refuses %s', name => expect(isMarketplaceName(name)).toBe(true));

  it.each(['Rani Wijaya', 'A**x', 'Rani (Shopee)', 'Toko Musik Jaya', 'Buyer', '王伟', 'Tokopedia 王伟', '', null, undefined])(
    'accepts %s', name => expect(isMarketplaceName(name)).toBe(false));

  it('knows which payment methods mean a marketplace order', () => {
    expect(isMarketplaceMethod('Saldo Tiktok')).toBe(true);
    expect(isMarketplaceMethod('Shopee')).toBe(true);
    expect(isMarketplaceMethod('ShopeePay')).toBe(false);
    expect(isMarketplaceMethod('QRIS USS')).toBe(false);
    expect(isMarketplaceMethod(undefined)).toBe(false);
  });
});
