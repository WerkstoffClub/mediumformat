import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { searchWhere } from "@/lib/search";
import { artistsLabel, formatLabel } from "@/lib/catalog";
import { effectivePrice, isWholesaleCustomer } from "@/lib/pricing";

// Instant results for the storefront search overlay. Matching lives in
// lib/search.ts so "See all results" on /shop agrees with the preview.
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ q, total: 0, results: [] });

  const where = searchWhere(q);
  const [rows, total, wholesale] = await Promise.all([
    prisma.product.findMany({
      where,
      take: 6,
      orderBy: { createdAt: "desc" },
      include: {
        release: { select: { artistsJson: true, formatsJson: true, year: true, coverUrl: true } },
        variants: { orderBy: { priceIdr: "asc" }, take: 1, select: { priceIdr: true, wholesalePriceIdr: true } },
      },
    }),
    prisma.product.count({ where }),
    isWholesaleCustomer(),
  ]);

  return NextResponse.json(
    {
      q,
      total,
      results: rows.map((p) => ({
        slug: p.slug,
        title: p.title,
        artist: p.release ? artistsLabel(p.release.artistsJson) : null,
        meta: [p.release ? formatLabel(p.release.formatsJson) : null, p.release?.year].filter(Boolean).join(" · "),
        cover: p.heroImage ?? p.release?.coverUrl ?? null,
        price: p.variants[0] ? effectivePrice(p.variants[0], wholesale) : null,
      })),
    },
    { headers: { "Cache-Control": "private, max-age=30" } },
  );
}
