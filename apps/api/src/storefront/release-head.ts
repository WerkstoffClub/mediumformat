import { Prisma, Release } from '@prisma/client';
import { feedCondition, feedDescription, releaseDisplayTitle } from '../social/social.util';

export type HeadRelease = Pick<
  Release,
  'id' | 'slug' | 'artist' | 'title' | 'label' | 'format' | 'genre' | 'catNumber' | 'year'
  | 'condition' | 'priceIdr' | 'stock' | 'preorder' | 'imageUrl' | 'seoTitle' | 'seoDescription'
>;

export const HEAD_RELEASE_SELECT = {
  id: true, slug: true, artist: true, title: true, label: true, format: true, genre: true,
  catNumber: true, year: true, condition: true, priceIdr: true, stock: true, preorder: true,
  imageUrl: true, seoTitle: true, seoDescription: true,
} satisfies Prisma.ReleaseSelect;

export const DEFAULT_OG_IMAGE = '/og-default.png';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: string | number) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

const STRIP = [
  /<meta\s[^>]*?property\s*=\s*["'](?:og|product):[^>]*>\s*/gi,
  /<meta\s[^>]*?name\s*=\s*["']description["'][^>]*>\s*/gi,
  /<link\s[^>]*?rel\s*=\s*["']canonical["'][^>]*>\s*/gi,
];

function availability(r: Pick<Release, 'stock' | 'preorder'>): string {
  if (r.stock > 0) return 'in stock';
  return r.preorder ? 'preorder' : 'out of stock';
}

function imageUrl(r: Pick<Release, 'imageUrl'>, origin: string): string {
  const u = r.imageUrl?.trim() ?? '';
  if (/^https?:\/\//i.test(u)) return u;
  return u.startsWith('/') ? origin + u : origin + DEFAULT_OG_IMAGE;
}

function description(r: HeadRelease): string {
  const text = (r.seoDescription?.trim() || feedDescription(r) || releaseDisplayTitle(r)).replace(/\s+/g, ' ').trim();
  return text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text;
}

/** Rewrite the storefront index.html <head> with one release's product meta tags. */
export function renderReleaseHead(indexHtml: string, release: HeadRelease, origin: string): string {
  const title = release.seoTitle || releaseDisplayTitle(release);
  const url = `${origin}/releases/${encodeURIComponent(release.slug ?? '')}`;
  const desc = description(release);
  const meta = (attr: 'name' | 'property', key: string, value: string | number) =>
    `<meta ${attr}="${key}" content="${esc(value)}" />`;
  const tags = [
    meta('name', 'description', desc),
    meta('property', 'og:type', 'product'),
    meta('property', 'og:title', `${title} | Medium Format`),
    meta('property', 'og:description', desc),
    meta('property', 'og:url', url),
    meta('property', 'og:site_name', 'Medium Format'),
    meta('property', 'og:image', imageUrl(release, origin)),
    meta('property', 'og:price:amount', release.priceIdr),
    meta('property', 'og:price:currency', 'IDR'),
    meta('property', 'product:price:amount', release.priceIdr),
    meta('property', 'product:price:currency', 'IDR'),
    meta('property', 'product:availability', availability(release)),
    meta('property', 'product:retailer_item_id', release.id),
    meta('property', 'product:brand', release.label ?? 'Medium Format'),
    meta('property', 'product:condition', feedCondition(release)),
    `<link rel="canonical" href="${esc(url)}" />`,
  ].map((t) => `  ${t}\n`).join('');

  let html = STRIP.reduce((h, re) => h.replace(re, () => ''), indexHtml);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(`${title} | Medium Format`)}</title>`);
  return html.replace(/<\/head>/i, (m) => `${tags}${m}`);
}
