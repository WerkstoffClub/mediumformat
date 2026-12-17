import { StorefrontService } from './storefront.service';
import { PUBLIC_RELEASE_SELECT } from './public-release';

/** In-memory Prisma stub covering categoryPage.findUnique + post.findMany. */
function makePrisma(page: any, posts: any[]) {
  return {
    categoryPage: { findUnique: jest.fn(async () => page) },
    post: { findMany: jest.fn(async () => posts) },
  } as any;
}

describe('StorefrontService.categoryPage', () => {
  it('attaches posts for a NEWS_CATEGORY page', async () => {
    const page = {
      slug: 'staff-picks',
      status: 'PUBLISHED',
      kind: 'NEWS_CATEGORY',
      newsCategoryKey: 'STAFF_PICKS',
    };
    const posts = [{ id: 'p1', slug: 'a', status: 'PUBLISHED' }];
    const svc = new StorefrontService(makePrisma(page, posts));

    const result: any = await svc.categoryPage('staff-picks');

    expect(result.posts).toEqual(posts);
  });

  it('does not attach posts for a PRODUCT_PAGE', async () => {
    const page = { slug: 'lps', status: 'PUBLISHED', kind: 'PRODUCT_PAGE', newsCategoryKey: null };
    const svc = new StorefrontService(makePrisma(page, []));

    const result: any = await svc.categoryPage('lps');

    expect(result.posts).toBeUndefined();
  });
});

describe('StorefrontService public release select', () => {
  const PRIVATE = ['costIdr', 'barcode', 'dealposVariantId', 'dealposProductId', 'channelListings'];
  const expectPublic = (select: any) => {
    expect(select).toEqual(PUBLIC_RELEASE_SELECT);
    for (const k of PRIVATE) expect(select[k]).toBeFalsy();
  };

  it('PUBLIC_RELEASE_SELECT is exactly the 25 public fields and none of the 14 internal ones', () => {
    expect(Object.keys(PUBLIC_RELEASE_SELECT).sort()).toEqual([
      'artist', 'catNumber', 'compareAtIdr', 'condition', 'featured', 'format', 'gallery', 'genre', 'id',
      'imageUrl', 'label', 'mediaGrade', 'notes', 'onSale', 'preorder', 'preorderEta', 'priceIdr',
      'seoDescription', 'seoTitle', 'sleeveGrade', 'slug', 'stock', 'title', 'tracks', 'year',
    ]);
    const EXCLUDED = [
      'costIdr', 'barcode', 'dealposProductId', 'dealposVariantId', 'channelListings', 'storeLocation',
      'shelfLocation', 'lowStockThreshold', 'weightG', 'discogsId', 'country', 'sizing', 'createdAt', 'updatedAt',
    ];
    for (const k of EXCLUDED) expect(PUBLIC_RELEASE_SELECT).not.toHaveProperty(k);
  });

  it('releaseBySlug selects only public fields', async () => {
    const findUnique = jest.fn(async () => ({ id: 'r1' }));
    const svc = new StorefrontService({ release: { findUnique } } as any);
    await svc.releaseBySlug('x');
    expectPublic((findUnique.mock.calls[0] as any[])[0].select);
  });

  it('releases and preorders use the public select', async () => {
    const findMany = jest.fn(async () => []);
    const svc = new StorefrontService({ release: { findMany } } as any);
    await svc.releases({});
    await svc.preorders();
    expect(findMany).toHaveBeenCalledTimes(2);
    for (const c of findMany.mock.calls as any[][]) expectPublic(c[0].select);
  });
});
