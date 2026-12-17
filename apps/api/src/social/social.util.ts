import { RecordFormat, Release, SocialSettings } from '@prisma/client';

export interface FeedRow {
  id: string;
  title: string;
  description: string;
  availability: 'in stock' | 'out of stock';
  condition: 'new' | 'used';
  price: string;
  link: string;
  image_link: string;
  brand: string;
  product_type: string;
}

export interface ListingWarning {
  releaseId: string;
  title: string;
  warnings: string[];
}

const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

/** "+62 812-3456-789" / "0812 3456 789" → "628123456789" (wa.me format). */
export function normalizeWaPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

export function fillTemplate(
  template: string,
  vars: { artist: string; title: string; price: string },
): string {
  return template
    .replace(/\{artist\}/g, vars.artist)
    .replace(/\{title\}/g, vars.title)
    .replace(/\{price\}/g, vars.price);
}

export function buildWaLink(
  phone: string,
  template: string,
  vars: { artist: string; title: string; price: string },
): string {
  const text = fillTemplate(template, vars);
  return `https://wa.me/${normalizeWaPhone(phone)}?text=${encodeURIComponent(text)}`;
}

export function releaseDisplayTitle(release: Pick<Release, 'artist' | 'title'>): string {
  return `${release.artist} – ${release.title}`;
}

export function formatPriceIdr(priceIdr: number): string {
  return `Rp ${idr.format(priceIdr)}`;
}

/** "LP · Genre · Label: … · Cat# … · (year)"; empty string when nothing is known. */
export function feedDescription(r: Pick<Release, 'format' | 'genre' | 'label' | 'catNumber' | 'year'>): string {
  return [
    r.format.replace(/_/g, ' '),
    r.genre,
    r.label && `Label: ${r.label}`,
    r.catNumber && `Cat# ${r.catNumber}`,
    r.year && `(${r.year})`,
  ].filter(Boolean).join(' · ');
}

export function feedCondition(r: Pick<Release, 'condition'>): 'new' | 'used' {
  return r.condition === 'M' ? 'new' : 'used';
}

/** Map a Release to a Meta Commerce Catalog feed row. */
export function releaseToFeedRow(release: Release, settings: SocialSettings): FeedRow {
  const title = releaseDisplayTitle(release);
  const price = formatPriceIdr(release.priceIdr);
  // Storefront product pages are addressed by slug, never by id
  const link = settings.storefrontUrlBase && release.slug
    ? `${settings.storefrontUrlBase.replace(/\/$/, '')}/${encodeURIComponent(release.slug)}`
    : settings.waPhone
      ? buildWaLink(settings.waPhone, settings.waTemplate, { artist: release.artist, title: release.title, price })
      : '';
  return {
    id: release.id,
    title,
    description: feedDescription(release) || releaseDisplayTitle(release),
    availability: release.stock > 0 ? 'in stock' : 'out of stock',
    condition: feedCondition(release),
    price: `${release.priceIdr} IDR`,
    link,
    image_link: release.imageUrl ?? '',
    brand: release.label ?? 'Medium Format',
    product_type: metaSetFor(release) ?? '',
  };
}

export function listingWarnings(release: Release, settings: SocialSettings): string[] {
  const warnings: string[] = [];
  if (!release.imageUrl) warnings.push('no image — Meta will reject this item');
  if (release.priceIdr <= 0) warnings.push('price is zero');
  if (release.stock <= 0) warnings.push('out of stock (listed as unavailable)');
  if (!settings.waPhone && !(settings.storefrontUrlBase && release.slug)) warnings.push('no WhatsApp number or storefront URL — link is empty');
  return warnings;
}

export const DEFAULT_CHANNELS = ['website', 'pos'] as const;

export function channelsOf(release: Pick<Release, 'channelListings'>): string[] {
  const v = release.channelListings;
  return Array.isArray(v) ? (v as string[]) : [...DEFAULT_CHANNELS];
}

export type MetaSet =
  | 'Vinyl' | 'Vinyl (Local)' | 'CD' | 'CD (Local)' | 'Cassette' | 'Cassette (Local)'
  | 'CD Players' | 'Cassette Players' | 'Turntables' | 'Accessories';

// DealPOS category leaf (stored in Release.genre by the sync), lowercased → Meta product set.
const SET_BY_GENRE: Record<string, MetaSet> = {
  'vinyl import': 'Vinyl',
  'vinyl local': 'Vinyl (Local)',
  'cd import': 'CD',
  'cd local': 'CD (Local)',
  'cassette import': 'Cassette',
  'cassette local (used)': 'Cassette (Local)',
  'cassette local (sealed)': 'Cassette (Local)',
  'cd players': 'CD Players',
  'cassette players': 'Cassette Players',
  'turntables': 'Turntables',
  'cd accessories': 'Accessories',
  'music gears': 'Accessories',
  'hardware': 'Accessories',
  'speakers': 'Accessories',
};

const BASE_BY_FORMAT: Partial<Record<RecordFormat, 'Vinyl' | 'CD' | 'Cassette'>> = {
  LP: 'Vinyl', TWO_LP: 'Vinyl', THREE_LP: 'Vinyl', TWELVE_INCH: 'Vinyl', SEVEN_INCH: 'Vinyl',
  CD: 'CD', TWO_CD: 'CD', CASSETTE: 'Cassette',
};

/** The Meta product set a release belongs to, or null when it stays out of the feed. */
export function metaSetFor(r: Pick<Release, 'genre' | 'format' | 'country'>): MetaSet | null {
  const genre = r.genre?.trim().toLowerCase() ?? '';
  if (genre === 'merch' || genre === 'ongkir') return null;
  const base = BASE_BY_FORMAT[r.format];
  if (genre === 'fam licensing') return base ? `${base} (Local)` : null; // MERCH has no base → stays out
  if (Object.prototype.hasOwnProperty.call(SET_BY_GENRE, genre)) return SET_BY_GENRE[genre];
  if (!base) return null;
  return /^(indonesia|id)$/i.test(r.country?.trim() ?? '') ? `${base} (Local)` : base;
}

export type IneligibleReason = 'no stock' | 'no photo' | 'no slug' | 'no category';

type EligibilityInput = Pick<Release, 'stock' | 'imageUrl' | 'slug' | 'genre' | 'format' | 'country'>;

// Ordered: first failing check wins. A new reason needs adding to IneligibleReason above too.
const ELIGIBILITY_CHECKS: Array<[IneligibleReason, (r: EligibilityInput) => boolean]> = [
  ['no stock', r => r.stock <= 0],
  ['no photo', r => !r.imageUrl],
  ['no slug', r => !r.slug],
  ['no category', r => metaSetFor(r) === null],
];
export function metaIneligibleReason(release: EligibilityInput): IneligibleReason | null {
  return ELIGIBILITY_CHECKS.find(([, failed]) => failed(release))?.[0] ?? null;
}

export function metaEligible(release: EligibilityInput): boolean {
  return metaIneligibleReason(release) === null;
}
