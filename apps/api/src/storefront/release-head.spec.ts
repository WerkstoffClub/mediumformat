import { renderReleaseHead, HeadRelease } from './release-head';

const ORIGIN = 'https://mediumformat.info';

const INDEX = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Medium Format® — Storefront</title>
  <meta name="description" content="site default" />
  <meta name="facebook-domain-verification" content="abc123" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Site" />
  <meta property="og:image" content="/og-default.png" />
  <meta property="product:price:amount" content="1" />
  <link rel="canonical" href="https://mediumformat.info/" />
  <script type="module" crossorigin src="/assets/index-abc.js"></script>
  <link rel="stylesheet" crossorigin href="/assets/index-abc.css">
</head>
<body><div id="root"></div></body>
</html>`;

const base: HeadRelease = {
  id: 'r1', slug: 'a-b', artist: 'A', title: 'B', label: 'Lbl', format: 'LP' as any,
  genre: 'Rock', catNumber: 'C1', year: 1999, condition: 'M' as any, priceIdr: 250000,
  stock: 2, preorder: false, imageUrl: 'https://img/x.jpg', seoTitle: null, seoDescription: null,
};
const render = (o: Partial<HeadRelease> = {}, html = INDEX) => renderReleaseHead(html, { ...base, ...o }, ORIGIN);
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('renderReleaseHead', () => {
  it('leaves exactly one of each default tag', () => {
    const out = render();
    expect(count(out, /property="og:type"/g)).toBe(1);
    expect(count(out, /property="og:image"/g)).toBe(1);
    expect(count(out, /name="description"/g)).toBe(1);
    expect(count(out, /rel="canonical"/g)).toBe(1);
    expect(count(out, /<title>/g)).toBe(1);
    expect(out).toContain('<title>A – B | Medium Format</title>');
    expect(out).toContain('content="product"');
    expect(out).toContain(`href="${ORIGIN}/releases/a-b"`);
    expect(out).toContain('property="product:retailer_item_id" content="r1"');
    expect(out).toContain('property="product:condition" content="new"');
    expect(out).toContain('property="product:brand" content="Lbl"');
    expect(out).toContain('property="product:availability" content="in stock"');
    expect(out).toContain('property="product:price:currency" content="IDR"');
  });

  it('uses seoTitle and escapes hostile values literally', () => {
    const out = render({ artist: `Ca$h & "Co" <x>'s`, seoTitle: null });
    expect(out).toContain('Ca$h &amp; &quot;Co&quot; &lt;x&gt;&#39;s – B | Medium Format');
    expect(out).not.toContain('<x>');
    expect(render({ seoTitle: 'Custom $&' })).toContain('<title>Custom $&amp; | Medium Format</title>');
  });

  it('handles uppercase </HEAD>', () => {
    const out = render({}, INDEX.replace('</head>', '</HEAD>'));
    expect(out).toContain('og:type');
    expect(out.indexOf('og:type')).toBeLessThan(out.indexOf('</HEAD>'));
  });

  it('resolves og:image', () => {
    expect(render({ imageUrl: '/uploads/a.jpg' })).toContain(`content="${ORIGIN}/uploads/a.jpg"`);
    expect(render({ imageUrl: 'ftp://x' })).toContain(`property="og:image" content="${ORIGIN}/og-default.png"`);
    expect(render({ imageUrl: null })).toContain(`property="og:image" content="${ORIGIN}/og-default.png"`);
  });

  it('computes availability', () => {
    expect(render({ stock: 0, preorder: true })).toContain('content="preorder"');
    expect(render({ stock: 0, preorder: false })).toContain('content="out of stock"');
    expect(render({ stock: 3, preorder: true })).toContain('content="in stock"');
  });

  it('condition other than M is used', () => {
    expect(render({ condition: 'VG' as any })).toContain('property="product:condition" content="used"');
  });

  it('truncates long descriptions to 200 chars', () => {
    const out = render({ seoDescription: `${'word  '.repeat(200)}` });
    const m = out.match(/name="description" content="([^"]*)"/)!;
    expect(m[1].length).toBeLessThanOrEqual(200);
    expect(m[1].endsWith('…')).toBe(true);
    expect(m[1]).not.toMatch(/\s{2}/);
  });

  it('builds the feed-style description when seoDescription is absent', () => {
    expect(render()).toContain('name="description" content="LP · Rock · Label: Lbl · Cat# C1 · (1999)"');
  });

  it('keeps the Facebook domain verification tag', () => {
    expect(render()).toContain('<meta name="facebook-domain-verification" content="abc123" />');
  });

  it('leaves scripts and stylesheets untouched', () => {
    const out = render();
    expect(out).toContain('<script type="module" crossorigin src="/assets/index-abc.js"></script>');
    expect(out).toContain('<link rel="stylesheet" crossorigin href="/assets/index-abc.css">');
  });
});

describe('renderReleaseHead whitespace seoDescription', () => {
  it('treats a whitespace-only seoDescription as absent', () => {
    const out = renderReleaseHead(INDEX, { ...base, seoDescription: '   ' }, ORIGIN);
    expect(out).toContain('name="description" content="LP · Rock · Label: Lbl · Cat# C1 · (1999)"');
  });
});
