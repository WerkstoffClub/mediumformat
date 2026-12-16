// Buying-assistant helpers (pure): prompt context and parsing of the model's JSON reply.
import type { TrendRow } from "@/lib/purchasing/trends";

export type Suggestion = { description: string; qty: number; reason: string };
export type SuggestResult = { ok: true; invoice: string; suggestions: Suggestion[] } | { ok: false; error: string };

export const MAX_LINES = 12;

// The invoice textarea splits on commas, semicolons and tabs, so a description must not contain them.
const clean = (s: string) => s.replace(/[\t,;]+/g, " ").replace(/\s+/g, " ").trim();

export function trendsContext(rows: TrendRow[]): string {
  return rows
    .slice(0, 30)
    .map((r) => {
      const ours = r.releases.length
        ? r.releases.slice(0, 4).map((x) => `"${x.title}" ${x.available} avail`).join("; ")
        : "none";
      return `#${r.bestPosition} ${r.artist} | top track "${r.topTrack}" | ${r.tracks} chart tracks | search ${r.searchInterest ?? "n/a"} | status ${r.status} | we carry: ${ours}`;
    })
    .join("\n");
}

export function parseSuggestions(text: string): Suggestion[] {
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
    .map((l) => {
      const o = l as { description?: unknown; qty?: unknown; reason?: unknown };
      return {
        description: clean(String(o.description ?? "")),
        qty: Math.min(20, Math.max(1, Math.round(Number(o.qty) || 1))),
        reason: String(o.reason ?? "").trim(),
      };
    })
    .filter((s) => s.description)
    .slice(0, MAX_LINES);
}
