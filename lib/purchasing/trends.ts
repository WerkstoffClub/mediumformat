// Purchasing assistant: what's trending in Indonesia (from doubledeer) against what we carry.
import { prisma } from "@/lib/db";
import { artistsLabel } from "@/lib/catalog";
import { getTrends, type ChartArtist, type TrendsSnapshot } from "@/lib/integrations/doubledeer/client";

export const LOW_STOCK = 2; // available units at or under this = "low"
const MAX_ARTISTS = 40;

export type StockStatus = "not_carried" | "out" | "low" | "in_stock";

export type CarriedRelease = { title: string; artist: string; available: number; sku: string };

export type TrendRow = ChartArtist & {
  searchInterest: number | null;
  available: number; // units available (on hand − reserved) across all locations and releases
  releases: CarriedRelease[]; // our releases by this artist, most stock first
  status: StockStatus;
};

export type PurchasingTrends =
  | { ok: true; chartDate: string | null; trendsDate: string | null; rows: TrendRow[]; demand: TrendsSnapshot["demandKeywords"] }
  | { ok: false; reason: string };

// Loose artist key: lower-case, no accents, no leading "the", no Discogs "(2)" suffix, no punctuation.
export function artistKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, "")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function stockStatus(carried: boolean, available: number): StockStatus {
  if (!carried) return "not_carried";
  if (available <= 0) return "out";
  if (available <= LOW_STOCK) return "low";
  return "in_stock";
}

export async function getPurchasingTrends(): Promise<PurchasingTrends> {
  const trends = await getTrends();
  if (!trends.ok) return trends;
  const { chart, searchInterest, chartDate, trendsDate, demandKeywords } = trends.data;
  const top = chart.slice(0, MAX_ARTISTS);
  if (!top.length) return { ok: true, chartDate, trendsDate, rows: [], demand: demandKeywords };

  // Releases whose credited artists match a trending artist, with their variants' stock.
  const wanted = new Set(top.map((a) => artistKey(a.artist)));
  const releases = await prisma.release.findMany({ select: { id: true, artistsJson: true } });
  const releaseIdsByArtist = new Map<string, string[]>();
  for (const r of releases) {
    const names = Array.isArray(r.artistsJson) ? (r.artistsJson as { name?: string }[]) : [];
    for (const n of names) {
      const k = n?.name ? artistKey(n.name) : "";
      if (k && wanted.has(k)) releaseIdsByArtist.set(k, [...(releaseIdsByArtist.get(k) ?? []), r.id]);
    }
  }
  const matchedIds = [...new Set([...releaseIdsByArtist.values()].flat())];
  const stocked = matchedIds.length
    ? await prisma.release.findMany({
        where: { id: { in: matchedIds } },
        select: {
          id: true,
          title: true,
          artistsJson: true,
          products: {
            where: { status: { not: "ARCHIVED" } },
            select: { variants: { select: { sku: true, stock: { select: { onHand: true, reserved: true } } } } },
          },
        },
      })
    : [];
  const releaseById = new Map(
    stocked.map((r) => {
      const variants = r.products.flatMap((p) => p.variants);
      const available = variants.reduce(
        (s, v) => s + v.stock.reduce((t, st) => t + Math.max(0, st.onHand - st.reserved), 0),
        0,
      );
      return [
        r.id,
        { title: r.title, artist: artistsLabel(r.artistsJson), available, sku: variants[0]?.sku ?? "", hasProduct: variants.length > 0 },
      ];
    }),
  );

  const rows: TrendRow[] = top.map((a) => {
    const k = artistKey(a.artist);
    const ours = (releaseIdsByArtist.get(k) ?? [])
      .map((id) => releaseById.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r?.hasProduct))
      .map(({ title, artist, available, sku }) => ({ title, artist, available, sku }))
      .sort((x, y) => y.available - x.available);
    const available = ours.reduce((s, r) => s + r.available, 0);
    return {
      ...a,
      searchInterest: searchInterest.get(a.artist.toLowerCase()) ?? null,
      available,
      releases: ours,
      status: stockStatus(ours.length > 0, available),
    };
  });

  return { ok: true, chartDate, trendsDate, rows, demand: demandKeywords };
}
