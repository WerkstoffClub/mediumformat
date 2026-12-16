/**
 * Marketplace stock check (dry run). Reads the shop and the back-office, changes neither.
 *
 *   pnpm --filter @mf/api channels auth-url shopee|tokopedia
 *   pnpm --filter @mf/api channels auth shopee <code> <shop_id>
 *   pnpm --filter @mf/api channels auth tokopedia <code>
 *   pnpm --filter @mf/api channels check shopee|tokopedia [--days=14] [--csv=export.csv] [--all]
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import { parseArgs } from 'util';
import { needsOrderCheck, planOrders, planStock, type CatalogueItem } from '../src/channels/channel-plan';
import { ChannelTokens } from '../src/channels/channel-tokens';
import { CHANNELS, type Channel } from '../src/channels/channel.types';
import { listingsFromCsv } from '../src/channels/listings-csv';
import { ShopeeClient } from '../src/channels/shopee.client';
import { TokopediaClient } from '../src/channels/tokopedia.client';
import { availableAt, homeLocationId } from '../src/locations/location-stock';
import { PrismaService } from '../src/prisma/prisma.service';
import { loadEnv } from './load-env';

const DEFAULT_DAYS = 14;
const PREVIEW_ROWS = 20;
const USAGE = 'Usage: channels auth-url <channel> | auth <channel> <code> [shop_id] | check <channel> [--days=14] [--csv=file] [--all]';

/** Stock held at a partner or event cannot be shipped from the shop, so only home stock counts. */
async function catalogue(prisma: PrismaService): Promise<CatalogueItem[]> {
  const [releases, locations] = await Promise.all([
    prisma.release.findMany({
      select: {
        id: true, artist: true, title: true, catNumber: true, barcode: true, stock: true, preorder: true, storeLocation: true,
        locationStock: { where: { qty: { not: 0 } }, select: { locationId: true, qty: true } },
      },
    }),
    prisma.location.findMany({ select: { id: true, kind: true, storeLocation: true, sortOrder: true, active: true } }),
  ]);
  return releases.map(r => {
    const home = homeLocationId(r.storeLocation, locations);
    const away = r.locationStock.filter(x => x.locationId !== home);
    return {
      id: r.id, sku: r.catNumber, barcode: r.barcode, title: `${r.artist} — ${r.title}`, preorder: r.preorder,
      available: home ? availableAt(home, home, r.stock, away) : Math.max(0, r.stock),
    };
  });
}

function table(title: string, rows: object[], all: boolean) {
  if (rows.length === 0) return;
  console.log(`\n${title} (${rows.length})`);
  console.table(all ? rows : rows.slice(0, PREVIEW_ROWS));
  if (!all && rows.length > PREVIEW_ROWS) console.log(`… ${rows.length - PREVIEW_ROWS} more, add --all to see them`);
}

async function check(channel: Channel, client: ShopeeClient | TokopediaClient, flags: { days?: string; csv?: string; all?: boolean }) {
  const { csv, all = false } = flags;
  const days = Number(flags.days ?? DEFAULT_DAYS);
  if (!Number.isInteger(days) || days < 1) throw new Error('--days must be a whole number above 0');
  if (csv === '') throw new Error('--csv needs a file name');
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const items = await catalogue(prisma);
    const listings = csv ? listingsFromCsv(fs.readFileSync(csv, 'utf8')) : await client.listings();
    const plan = planStock(items, listings);
    const until = new Date();
    const orders = csv ? null : planOrders(items, await client.orders(new Date(until.getTime() - days * 86_400_000), until));
    console.log(`${channel}: DRY RUN, nothing was changed${csv ? ` (listings from ${csv})` : ''}`);
    console.table({
      listings: listings.length, 'would change': plan.changes.length, 'already right': plan.unchanged,
      'needs fixing': plan.problems.length, 'in stock, not listed': plan.notListed.length,
    });
    table('Would change', plan.changes.map(c => ({ sku: c.listing.sellerSku, title: c.listing.title.slice(0, 40), from: c.from, to: c.to, check: orders && needsOrderCheck(c, orders) ? 'sold recently: is the order booked?' : '' })), all);
    table('Needs fixing', plan.problems.map(p => ({ reason: p.reason, sku: p.listing.sellerSku, title: p.listing.title.slice(0, 40), stock: p.listing.stock, product: p.listing.productId })), all);
    if (all) table('In stock, not listed', plan.notListed.map(i => ({ sku: i.sku, title: i.title.slice(0, 50), stock: i.available })), all);

    if (!orders) return;
    console.log(`\nOrders in the last ${days} days: ${orders.orders}`);
    table('Units sold per release', orders.take.map(t => ({ title: t.title.slice(0, 50), qty: t.qty })), all);
    table('Order lines without a match', orders.unmatched, all);
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  loadEnv();
  const { values: flags, positionals } = parseArgs({
    args: process.argv.slice(2).filter(a => a !== '--'),
    allowPositionals: true,
    options: { days: { type: 'string' }, csv: { type: 'string' }, all: { type: 'boolean' } },
  });
  const [command, name, code, shopId] = positionals;
  const channel = name?.toUpperCase() as Channel;
  if (!CHANNELS.includes(channel)) throw new Error(USAGE);

  const tokens = new ChannelTokens();
  const client = channel === 'SHOPEE' ? new ShopeeClient(tokens) : new TokopediaClient(tokens);
  if (command === 'auth-url' && positionals.length === 2) {
    const state = randomBytes(16).toString('hex');
    console.log(`Open this link, approve, then copy "code" from the address bar.\nCheck that "state" there is ${state}\n\n${client.authUrl(state)}`);
  } else if (command === 'auth' && code) {
    if (client instanceof ShopeeClient) {
      if (!/^\d+$/.test(shopId ?? '')) throw new Error('Shopee also needs the shop_id from the address bar');
      await client.connect(code, Number(shopId));
    } else {
      await client.connect(code);
    }
    console.log(`${channel} connected.`);
  } else if (command === 'check' && positionals.length === 2) {
    await check(channel, client, flags);
  } else {
    throw new Error(USAGE);
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
