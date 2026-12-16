// doubledeer (seedlink OS) — read-only access to its music trend data in dd-db.
//
// dd-db's REST API is PostgREST behind Caddy, with the same paths as Supabase. Both stacks run on dd-vps:
//   DOUBLEDEER_API_URL   e.g. http://dd-db-proxy-1:8000 when the api container joins dd-db's Docker
//                        network (see deploy/docker/docker-compose.yml), or
//                        https://dd-vps.tail9b9f75.ts.net:9443 from a machine on the tailnet
//   DOUBLEDEER_READ_KEY  the "READ only" key from `ssh root@dd-vps '/opt/doubledeer/infra/db/db.sh keys'`
// Without them, or when dd-db can't be reached, getTrendSnapshot() returns { ok: false, reason }.

export type ChartArtist = {
  artist: string;
  bestPosition: number; // best (lowest) Spotify Indonesia daily chart position today
  previousPosition: number | null; // yesterday's position of that same track (null = new entry)
  tracks: number; // tracks this artist has on today's chart
  topTrack: string;
  streams: number; // today's streams, summed over the artist's charting tracks
};

export type TrendSnapshot = {
  chartDate: string | null; // kworb Spotify Indonesia daily chart date
  trendsDate: string | null; // Google Trends (doubledeer search_trends) date
  chart: ChartArtist[]; // ordered by best position
  searchInterest: Record<string, number>; // lower-cased artist → Google Trends interest in Indonesia (0–100)
  demandKeywords: { keyword: string; interest: number }[]; // music demand keywords, e.g. "konser"
};

export type TrendSnapshotResult = { ok: true; data: TrendSnapshot } | { ok: false; reason: string };

export type ChartRow = {
  artist_name: string | null;
  track_name: string | null;
  chart_position: number | null;
  previous_position: number | null;
  streams_today: number | null;
  streams: number | null;
};
type TrendRow = { keyword: string | null; artist_name: string | null; data_type: string; metric_value: number | null };

const CACHE_MS = 60 * 60 * 1000; // doubledeer refreshes these once a day
const TIMEOUT_MS = 6000;

class NotConfigured extends Error {}

// Primary artist of a chart row ("A, B & C" or "A feat. B" → "A").
const primary = (name: string) => name.split(/\s*(?:,|&| x | feat\.? | ft\.? )\s*/i)[0].trim();

export function aggregateChart(rows: ChartRow[]): ChartArtist[] {
  const by = new Map<string, ChartArtist>();
  for (const r of rows) {
    if (!r.artist_name || r.chart_position == null) continue;
    const artist = primary(r.artist_name);
    if (!artist) continue;
    const k = artist.toLowerCase();
    const streams = Number(r.streams_today ?? r.streams ?? 0);
    const cur = by.get(k);
    if (!cur) {
      by.set(k, {
        artist,
        bestPosition: r.chart_position,
        previousPosition: r.previous_position,
        tracks: 1,
        topTrack: r.track_name ?? '',
        streams,
      });
    } else {
      cur.tracks += 1;
      cur.streams += streams;
      if (r.chart_position < cur.bestPosition) {
        cur.bestPosition = r.chart_position;
        cur.previousPosition = r.previous_position;
        cur.topTrack = r.track_name ?? cur.topTrack;
      }
    }
  }
  return [...by.values()].sort((a, b) => a.bestPosition - b.bestPosition);
}

export class DoubledeerClient {
  private cache: { at: number; value: TrendSnapshotResult } | null = null;

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async rest<T>(path: string): Promise<T> {
    const base = process.env.DOUBLEDEER_API_URL?.replace(/\/+$/, '');
    const key = process.env.DOUBLEDEER_READ_KEY;
    if (!base || !key) throw new NotConfigured();
    const res = await this.fetchImpl(`${base}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`dd-db ${res.status} on ${path.split('?')[0]}`);
    return (await res.json()) as T;
  }

  /** Latest Spotify Indonesia chart + Google Trends from dd-db; successful results are cached for an hour. */
  async getTrendSnapshot(): Promise<TrendSnapshotResult> {
    if (this.cache?.value.ok && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const value = await this.load();
    if (value.ok) this.cache = { at: Date.now(), value };
    return value;
  }

  private async load(): Promise<TrendSnapshotResult> {
    try {
      const [chartDay, trendDay] = await Promise.all([
        this.rest<{ chart_date: string }[]>(
          'chart_entries?select=chart_date&source=eq.kworb_spotify&country_code=eq.id&order=chart_date.desc&limit=1',
        ),
        this.rest<{ date_recorded: string }[]>(
          'trends_data?select=date_recorded&source=eq.google_trends&order=date_recorded.desc&limit=1',
        ),
      ]);
      const chartDate = chartDay[0]?.chart_date ?? null;
      const trendsDate = trendDay[0]?.date_recorded ?? null;

      const [chartRows, trendRows] = await Promise.all([
        chartDate
          ? this.rest<ChartRow[]>(
              'chart_entries?select=artist_name,track_name,chart_position,previous_position,streams_today,streams' +
                `&source=eq.kworb_spotify&country_code=eq.id&chart_date=eq.${chartDate}&order=chart_position.asc&limit=200`,
            )
          : Promise.resolve([] as ChartRow[]),
        trendsDate
          ? this.rest<TrendRow[]>(
              'trends_data?select=keyword,artist_name,data_type,metric_value&source=eq.google_trends' +
                `&date_recorded=eq.${trendsDate}&data_type=in.(artist_interest,music_demand)&geo=eq.ID&limit=500`,
            )
          : Promise.resolve([] as TrendRow[]),
      ]);

      const searchInterest: Record<string, number> = {};
      const demand = new Map<string, number>();
      for (const t of trendRows) {
        const v = Number(t.metric_value ?? 0);
        const name = t.artist_name || t.keyword;
        if (t.data_type === 'artist_interest' && name) {
          const k = name.toLowerCase();
          searchInterest[k] = Math.max(searchInterest[k] ?? 0, v);
        } else if (t.data_type === 'music_demand' && t.keyword) {
          demand.set(t.keyword, Math.max(demand.get(t.keyword) ?? 0, v));
        }
      }

      return {
        ok: true,
        data: {
          chartDate,
          trendsDate,
          chart: aggregateChart(chartRows),
          searchInterest,
          demandKeywords: [...demand.entries()]
            .map(([keyword, interest]) => ({ keyword, interest }))
            .sort((a, b) => b.interest - a.interest),
        },
      };
    } catch (e) {
      if (e instanceof NotConfigured) {
        return { ok: false, reason: 'Not connected: set DOUBLEDEER_API_URL and DOUBLEDEER_READ_KEY in api.env.' };
      }
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false, reason: `Couldn't reach doubledeer (${msg}).` };
    }
  }
}
