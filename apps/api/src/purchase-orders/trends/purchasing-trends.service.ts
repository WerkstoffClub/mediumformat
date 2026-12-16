import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { type ChartArtist, DoubledeerClient } from './doubledeer.client';

const MAX_ARTISTS = 40;
const MAX_LINES = 12;

export type StockStatus = 'not_carried' | 'out' | 'low' | 'in_stock';

export type CarriedRelease = { id: string; title: string; format: string; stock: number };

export type TrendRow = ChartArtist & {
  searchInterest: number | null;
  stock: number; // units across all our releases by this artist (Release.stock)
  releases: CarriedRelease[]; // most stock first
  status: StockStatus;
};

export type PurchasingTrends =
  | {
      ok: true;
      chartDate: string | null;
      trendsDate: string | null;
      rows: TrendRow[];
      demand: { keyword: string; interest: number }[];
    }
  | { ok: false; reason: string };

export type Suggestion = { description: string; qtyOrdered: number; releaseId: string | null; reason: string };

/** Loose artist key: lower-case, no accents, no leading "the", no Discogs "(2)" suffix, no punctuation. */
export function artistKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Each release has its own low-stock threshold (default 2); the artist is low when any carried release is. */
export function stockStatus(releases: Array<{ stock: number; lowStockThreshold: number }>): StockStatus {
  if (!releases.length) return 'not_carried';
  const total = releases.reduce((s, r) => s + Math.max(0, r.stock), 0);
  if (total <= 0) return 'out';
  if (releases.some(r => r.stock <= r.lowStockThreshold)) return 'low';
  return 'in_stock';
}

const FORMAT_LABEL: Record<string, string> = {
  LP: 'LP', TWO_LP: '2xLP', THREE_LP: '3xLP', TWELVE_INCH: '12"', SEVEN_INCH: '7"',
  CD: 'CD', TWO_CD: '2xCD', CASSETTE: 'Cassette', MERCH: 'Merch',
};

export function trendsContext(rows: TrendRow[]): string {
  return rows
    .slice(0, 30)
    .map(r => {
      const ours = r.releases.length
        ? r.releases.slice(0, 4).map(x => `[${x.id}] "${x.title}" ${x.format} stock ${x.stock}`).join('; ')
        : 'none';
      return `#${r.bestPosition} ${r.artist} | top track "${r.topTrack}" | ${r.tracks} chart tracks | search ${r.searchInterest ?? 'n/a'} | status ${r.status} | we carry: ${ours}`;
    })
    .join('\n');
}

/** Parse the model's JSON reply. releaseId is kept only when it names one of our carried releases. */
export function parseSuggestions(text: string, knownReleaseIds: Set<string>): Suggestion[] {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const lines = (data as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) return [];
  return lines
    .map(l => {
      const o = l as { description?: unknown; qty?: unknown; releaseId?: unknown; reason?: unknown };
      const id = typeof o.releaseId === 'string' && knownReleaseIds.has(o.releaseId) ? o.releaseId : null;
      return {
        description: String(o.description ?? '').replace(/\s+/g, ' ').trim(),
        qtyOrdered: Math.min(20, Math.max(1, Math.round(Number(o.qty) || 1))),
        releaseId: id,
        reason: String(o.reason ?? '').trim(),
      };
    })
    .filter(s => s.description)
    .slice(0, MAX_LINES);
}

/** Purchasing assistant: what's trending in Indonesia (doubledeer) against what we carry. */
@Injectable()
export class PurchasingTrendsService {
  private readonly dd = new DoubledeerClient();

  constructor(private prisma: PrismaService) {}

  async getTrends(): Promise<PurchasingTrends> {
    const snap = await this.dd.getTrendSnapshot();
    if (!snap.ok) return snap;
    const { chart, searchInterest, chartDate, trendsDate, demandKeywords } = snap.data;
    const top = chart.slice(0, MAX_ARTISTS);
    if (!top.length) return { ok: true, chartDate, trendsDate, rows: [], demand: demandKeywords };

    const wanted = new Set(top.map(a => artistKey(a.artist)));
    const catalog = await this.prisma.release.findMany({
      where: { format: { not: 'MERCH' } },
      select: { id: true, artist: true, title: true, format: true, stock: true, lowStockThreshold: true },
    });
    const byArtist = new Map<string, typeof catalog>();
    for (const r of catalog) {
      const k = artistKey(r.artist);
      if (wanted.has(k)) byArtist.set(k, [...(byArtist.get(k) ?? []), r]);
    }

    const rows: TrendRow[] = top.map(a => {
      const ours = [...(byArtist.get(artistKey(a.artist)) ?? [])].sort((x, y) => y.stock - x.stock);
      return {
        ...a,
        searchInterest: searchInterest[a.artist.toLowerCase()] ?? null,
        stock: ours.reduce((s, r) => s + Math.max(0, r.stock), 0),
        releases: ours.map(r => ({ id: r.id, title: r.title, format: FORMAT_LABEL[r.format] ?? r.format, stock: r.stock })),
        status: stockStatus(ours),
      };
    });
    return { ok: true, chartDate, trendsDate, rows, demand: demandKeywords };
  }

  /** Draft PO lines from the trends + our stock. Unit cost is left for the buyer (supplier price list). */
  async suggest(): Promise<{ suggestions: Suggestion[]; chartDate: string | null }> {
    if (!process.env.OPENROUTER_API_KEY) throw new ServiceUnavailableException('OPENROUTER_API_KEY is not configured');
    const trends = await this.getTrends();
    if (!trends.ok) throw new ServiceUnavailableException(trends.reason);
    if (!trends.rows.length) throw new ServiceUnavailableException('No trend data from doubledeer yet.');

    const base = process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1';
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL ?? 'openai/gpt-4o-mini',
        temperature: 0.3,
        max_tokens: 1500,
        messages: [
          {
            role: 'system',
            content:
              'You are the buying assistant of Medium Format, an independent record shop in Jakarta selling vinyl, CDs and cassettes. ' +
              'You draft purchase-order lines from music trend data. Be conservative: small shop, qty 1–5 per line unless an artist is #1–10 and out of stock. ' +
              'Priority: (1) restock releases we carry that are out or low — use their exact title and put their [id] in releaseId; ' +
              "(2) for top-ranked trending artists we don't carry, suggest one well-known physical release (album, not single) that really exists, releaseId null — if unsure it exists on vinyl/CD/cassette, say so in the reason. " +
              'Skip artists we have plenty of. Never invent prices. ' +
              `Return JSON only: {"lines":[{"description":"Artist — Title (LP|CD|Cassette)","qty":2,"releaseId":"id or null","reason":"short reason"}]} with at most ${MAX_LINES} lines.`,
          },
          {
            role: 'user',
            content:
              `Spotify Indonesia daily chart ${trends.chartDate ?? '?'}, Google Trends ${trends.trendsDate ?? '?'} (search = interest 0–100 in Indonesia).\n` +
              `Status: not_carried | out | low (at or under the release's low-stock threshold) | in_stock.\n\n${trendsContext(trends.rows)}`,
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new ServiceUnavailableException(`Buying assistant failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const known = new Set(trends.rows.flatMap(r => r.releases.map(x => x.id)));
    const suggestions = parseSuggestions(data.choices?.[0]?.message?.content ?? '', known);
    if (!suggestions.length) throw new ServiceUnavailableException('The assistant returned no usable lines. Try again.');
    return { suggestions, chartDate: trends.chartDate };
  }
}
