"use server";

import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { chat } from "@/lib/integrations/openrouter/client";
import { getPurchasingTrends } from "@/lib/purchasing/trends";
import { MAX_LINES, parseSuggestions, trendsContext, type SuggestResult } from "@/lib/purchasing/suggest";

// Draft purchase-order lines from what's trending in Indonesia vs. our stock. Unit cost is left at 0:
// the buyer fills it in from the supplier's price list before creating the PO.
export async function suggestFromTrends(): Promise<SuggestResult> {
  const session = await auth();
  if (!can(session?.user?.role, "inventory.adjust")) return { ok: false, error: "Forbidden" };

  const trends = await getPurchasingTrends();
  if (!trends.ok) return { ok: false, error: trends.reason };
  if (!trends.rows.length) return { ok: false, error: "No trend data from doubledeer yet." };

  let reply: string;
  try {
    reply = await chat(
      [
        {
          role: "system",
          content:
            "You are the buying assistant of Medium Format, an independent record shop in Jakarta selling vinyl, CDs and cassettes. " +
            "You draft purchase-order lines from music trend data. Be conservative: small indie shop, qty 1–5 per line unless an artist is #1–10 and out of stock. " +
            "Priority: (1) restock releases we already carry that are out of stock or low, using their exact titles; " +
            "(2) for top-ranked trending artists we don't carry, suggest one well-known physical release (album, not single) that really exists — if unsure it exists on vinyl/CD, say so in the reason. " +
            "Skip artists we have plenty of. Never invent prices. " +
            `Return JSON only: {"lines":[{"description":"Artist — Title (LP|CD|Cassette)","qty":2,"reason":"short reason"}]} with at most ${MAX_LINES} lines.`,
        },
        {
          role: "user",
          content:
            `Spotify Indonesia daily chart ${trends.chartDate ?? "?"}, Google Trends ${trends.trendsDate ?? "?"} (search = interest 0–100 in Indonesia).\n` +
            `Status: not_carried | out | low (≤2 available) | in_stock.\n\n${trendsContext(trends.rows)}`,
        },
      ],
      { temperature: 0.3, maxTokens: 1500 },
    );
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  const suggestions = parseSuggestions(reply ?? "");
  if (!suggestions.length) return { ok: false, error: "The assistant returned no usable lines. Try again." };
  return {
    ok: true,
    suggestions,
    invoice: suggestions.map((s) => `${s.description}, ${s.qty}, 0`).join("\n"),
  };
}
