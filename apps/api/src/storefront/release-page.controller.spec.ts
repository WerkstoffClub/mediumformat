import { ReleasePageController, RELEASE_SLUG_RE } from './release-page.controller';

const INDEX = '<!doctype html><html><head><title>Site</title></head><body></body></html>';
const rel = {
  id: 'r1', slug: 'a-b', artist: 'A', title: 'B', label: 'Lbl', format: 'LP', genre: 'Rock',
  catNumber: 'C1', year: 1999, condition: 'M', priceIdr: 250000, stock: 2, preorder: false,
  imageUrl: 'https://img/x.jpg', seoTitle: null, seoDescription: null,
};

function mkRes() {
  const res: any = { headers: {} as Record<string, string>, code: 0, body: '' };
  res.status = (c: number) => ((res.code = c), res);
  res.set = (h: Record<string, string>) => (Object.assign(res.headers, h), res);
  res.send = (b: string) => ((res.body = b), res);
  return res;
}
function setup(svc: Partial<{ releaseForHead: jest.Mock }>) {
  const index = { read: jest.fn(() => INDEX) };
  const ctrl = new ReleasePageController(svc as any, index as any);
  return { ctrl, index };
}

describe('ReleasePageController', () => {
  it('known slug -> 200 with og:title', async () => {
    const { ctrl } = setup({ releaseForHead: jest.fn(async () => rel) });
    const res = mkRes();
    await ctrl.page('a-b', res);
    expect(res.code).toBe(200);
    expect(res.body).toContain('og:title');
  });

  it('unknown slug -> 404 with untouched index', async () => {
    const { ctrl } = setup({ releaseForHead: jest.fn(async () => null) });
    const res = mkRes();
    await ctrl.page('nope', res);
    expect(res.code).toBe(404);
    expect(res.body).toBe(INDEX);
  });

  it('invalid slug -> 404 and the service is never called', async () => {
    const releaseForHead = jest.fn();
    const { ctrl } = setup({ releaseForHead });
    const res = mkRes();
    await ctrl.page('Bad%20Slug', res);
    expect(res.code).toBe(404);
    expect(res.body).toBe(INDEX);
    expect(releaseForHead).not.toHaveBeenCalled();
  });

  it('a 201-char valid slug reaches the service (no length cap)', async () => {
    const releaseForHead = jest.fn(async () => null);
    const { ctrl } = setup({ releaseForHead });
    const slug = 'a'.repeat(201);
    const res = mkRes();
    await ctrl.page(slug, res);
    expect(releaseForHead).toHaveBeenCalledWith(slug);
    expect(res.code).toBe(404);
  });

  it('service throwing -> 200 with untouched index', async () => {
    const { ctrl } = setup({ releaseForHead: jest.fn(async () => { throw new Error('db'); }) });
    const res = mkRes();
    await ctrl.page('a-b', res);
    expect(res.code).toBe(200);
    expect(res.body).toBe(INDEX);
  });

  it.each([
    ['200', rel],
    ['404', null],
  ])('sets headers on the %s response', async (_n, value) => {
    const { ctrl } = setup({ releaseForHead: jest.fn(async () => value) });
    const res = mkRes();
    await ctrl.page('a-b', res);
    expect(res.headers).toEqual({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Robots-Tag': 'noindex',
    });
  });

  it('skips the throttler on the controller class', () => {
    expect(Reflect.getMetadata('THROTTLER:SKIP' + 'default', ReleasePageController)).toBe(true);
  });

  it('exports the slug pattern', () => {
    expect(RELEASE_SLUG_RE.test('a-b-1')).toBe(true);
    expect(RELEASE_SLUG_RE.test('A b')).toBe(false);
  });
});
