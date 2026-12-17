import { RecordCondition, RecordFormat, Release, SocialSettings, StoreLocation } from '@prisma/client';
import {
  buildWaLink,
  channelsOf,
  metaEligible,
  metaIneligibleReason,
  fillTemplate,
  listingWarnings,
  metaSetFor,
  normalizeWaPhone,
  releaseToFeedRow,
} from './social.util';

const release = (overrides: Partial<Release> = {}): Release => ({
  id: 'rel-1',
  artist: 'Duster',
  title: 'Stratosphere',
  label: 'Numero Group',
  catNumber: 'NUM-901',
  year: 2019,
  format: RecordFormat.LP,
  genre: 'Shoegaze',
  condition: RecordCondition.M,
  priceIdr: 550000,
  stock: 3,
  notes: null,
  imageUrl: 'https://img.example/cover.jpg',
  barcode: '0825764607896',
  storeLocation: StoreLocation.MAIN_STORE,
  shelfLocation: null,
  lowStockThreshold: 2,
  discogsId: null,
  dealposProductId: null,
  dealposVariantId: null,
  costIdr: null,
  country: null,
  compareAtIdr: null,
  weightG: null,
  mediaGrade: null,
  sleeveGrade: null,
  tracks: null,
  sizing: null,
  channelListings: null,
  slug: null,
  seoTitle: null,
  seoDescription: null,
  featured: false,
  preorder: false,
  preorderEta: null,
  onSale: false,
  gallery: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const settings = (overrides: Partial<SocialSettings> = {}): SocialSettings => ({
  id: 1,
  waPhone: '0812-3456-7890',
  waTemplate: "Hi! I'd like to buy *{title}* ({price})",
  igUsername: null,
  fbPageUrl: null,
  storefrontUrlBase: null,
  feedEnabled: true,
  updatedAt: new Date(),
  ...overrides,
});

describe('normalizeWaPhone', () => {
  test('converts Indonesian leading zero to 62', () => {
    expect(normalizeWaPhone('0812-3456-7890')).toBe('6281234567890');
  });

  test('strips plus and spaces', () => {
    expect(normalizeWaPhone('+62 812 3456 7890')).toBe('6281234567890');
  });
});

describe('fillTemplate / buildWaLink', () => {
  test('replaces all placeholders', () => {
    expect(fillTemplate('{artist} - {title} - {price}', { artist: 'A', title: 'T', price: 'P' })).toBe('A - T - P');
  });

  test('builds an encoded wa.me link', () => {
    const link = buildWaLink('08123', 'Buy {title} & more', { artist: 'A', title: 'T', price: 'P' });
    expect(link).toBe('https://wa.me/628123?text=Buy%20T%20%26%20more');
  });
});

describe('releaseToFeedRow', () => {
  test('maps a mint in-stock release', () => {
    const row = releaseToFeedRow(release(), settings());
    expect(row).toMatchObject({
      id: 'rel-1',
      title: 'Duster – Stratosphere',
      availability: 'in stock',
      condition: 'new',
      price: '550000 IDR',
      image_link: 'https://img.example/cover.jpg',
      brand: 'Numero Group',
    });
    expect(row.link).toContain('https://wa.me/6281234567890?text=');
    expect(row.description).toContain('Shoegaze');
  });

  test('non-mint condition maps to used; zero stock to out of stock', () => {
    const row = releaseToFeedRow(release({ condition: RecordCondition.VG, stock: 0 }), settings());
    expect(row.condition).toBe('used');
    expect(row.availability).toBe('out of stock');
  });

  test('links to the storefront product page by slug when configured', () => {
    const row = releaseToFeedRow(
      release({ slug: 'duster-stratosphere-lp' }),
      settings({ storefrontUrlBase: 'https://mediumformat.info/releases/' }),
    );
    expect(row.link).toBe('https://mediumformat.info/releases/duster-stratosphere-lp');
  });

  test('falls back to WhatsApp when the release has no slug', () => {
    const row = releaseToFeedRow(release(), settings({ storefrontUrlBase: 'https://mediumformat.info/releases' }));
    expect(row.link).toContain('https://wa.me/6281234567890?text=');
  });

  test('empty link when neither storefront nor phone set', () => {
    const row = releaseToFeedRow(release(), settings({ waPhone: null }));
    expect(row.link).toBe('');
  });
});

describe('listingWarnings', () => {
  test('flags missing image, zero price, no stock, no link target', () => {
    const warnings = listingWarnings(
      release({ imageUrl: null, priceIdr: 0, stock: 0 }),
      settings({ waPhone: null }),
    );
    expect(warnings).toHaveLength(4);
  });

  test('clean release has no warnings', () => {
    expect(listingWarnings(release(), settings())).toHaveLength(0);
  });
});

describe('channelsOf', () => {
  it('defaults to website + pos when nothing is stored', () => {
    expect(channelsOf({ channelListings: null })).toEqual(['website', 'pos']);
  });
  it('returns the stored array', () => {
    expect(channelsOf({ channelListings: ['pos', 'meta'] })).toEqual(['pos', 'meta']);
  });
});

describe('metaIneligibleReason', () => {
  const ok = { stock: 2, imageUrl: 'https://i/x.jpg', slug: 'a-b', genre: 'Vinyl Import', format: RecordFormat.LP, country: null };
  it('flags each missing requirement', () => {
    expect(metaIneligibleReason({ ...ok, stock: 0 })).toBe('no stock');
    expect(metaIneligibleReason({ ...ok, imageUrl: null })).toBe('no photo');
    expect(metaIneligibleReason({ ...ok, imageUrl: '' })).toBe('no photo');
    expect(metaIneligibleReason({ ...ok, slug: null })).toBe('no slug');
  });
  it('checks stock before photo before slug', () => {
    expect(metaIneligibleReason({ ...ok, stock: 0, imageUrl: null, slug: null })).toBe('no stock');
    expect(metaIneligibleReason({ ...ok, stock: 1, imageUrl: null, slug: null })).toBe('no photo');
  });
  it('flags a release with no product set last', () => {
    expect(metaIneligibleReason({ ...ok, genre: 'Merch' })).toBe('no category');
    expect(metaIneligibleReason({ ...ok, genre: 'Merch', slug: null })).toBe('no slug');
  });
  it('is null when everything is present', () => {
    expect(metaIneligibleReason(ok)).toBeNull();
    expect(metaEligible(ok)).toBe(true);
    expect(metaEligible({ ...ok, stock: 0 })).toBe(false);
  });
});

describe('metaSetFor', () => {
  const F = RecordFormat;
  it.each([
    ['Vinyl Import', F.LP, null, 'Vinyl'],
    ['Vinyl Local', F.LP, null, 'Vinyl (Local)'],
    ['CD Import', F.CD, null, 'CD'],
    ['CD Local', F.CD, null, 'CD (Local)'],
    ['Cassette Import', F.CASSETTE, null, 'Cassette'],
    ['Cassette Local (Used)', F.CASSETTE, null, 'Cassette (Local)'],
    ['Cassette Local (Sealed)', F.CASSETTE, null, 'Cassette (Local)'],
    ['CD Players', F.CD, null, 'CD Players'],
    ['Cassette Players', F.CASSETTE, null, 'Cassette Players'],
    ['Turntables', F.LP, null, 'Turntables'],
    ['CD Accessories', F.MERCH, null, 'Accessories'],
    ['Music Gears', F.MERCH, null, 'Accessories'],
    ['Hardware', F.MERCH, null, 'Accessories'],
    ['Speakers', F.MERCH, null, 'Accessories'],
    ['FAM Licensing', F.CD, null, 'CD (Local)'],
    ['FAM Licensing', F.TWO_CD, null, 'CD (Local)'],
    ['FAM Licensing', F.CASSETTE, null, 'Cassette (Local)'],
    ['FAM Licensing', F.LP, null, 'Vinyl (Local)'],
    ['FAM Licensing', F.TWO_LP, null, 'Vinyl (Local)'],
    ['FAM Licensing', F.THREE_LP, null, 'Vinyl (Local)'],
    ['FAM Licensing', F.TWELVE_INCH, null, 'Vinyl (Local)'],
    ['FAM Licensing', F.SEVEN_INCH, null, 'Vinyl (Local)'],
    ['FAM Licensing', F.MERCH, null, null],
    ['vinyl import', F.LP, null, 'Vinyl'],
    ['Merch', F.MERCH, null, null],
    ['Merch', F.LP, null, null],
    ['Ongkir', F.LP, null, null],
    ['ongkir', F.MERCH, null, null],
    ['Jazz', F.LP, 'Indonesia', 'Vinyl (Local)'],
    ['Jazz', F.SEVEN_INCH, 'ID', 'Vinyl (Local)'],
    ['Jazz', F.TWO_CD, 'Japan', 'CD'],
    [null, F.CASSETTE, null, 'Cassette'],
    [null, F.MERCH, null, null],
    ['constructor', F.LP, null, 'Vinyl'],
  ])('%s / %s / %s -> %s', (genre, format, country, expected) => {
    expect(metaSetFor({ genre, format, country })).toBe(expected);
  });
});
