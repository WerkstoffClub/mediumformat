import type { PurchasingTrends, StockStatus } from "@/lib/purchasing/trends";
import { LOW_STOCK } from "@/lib/purchasing/trends";

const STATUS: Record<StockStatus, { label: string; cls: string }> = {
  not_carried: { label: "not carried", cls: "pill pill-info" },
  out: { label: "out of stock", cls: "pill pill-danger" },
  low: { label: "low", cls: "pill pill-warn" },
  in_stock: { label: "in stock", cls: "pill pill-ok" },
};

function move(position: number, previous: number | null) {
  if (previous == null) return <span className="pill pill-info">new</span>;
  const d = previous - position;
  if (d === 0) return <span className="cell-sub">=</span>;
  return <span className="mono">{d > 0 ? `▲${d}` : `▼${-d}`}</span>;
}

// "What's trending" for purchasing: Spotify Indonesia daily chart + Google Trends interest (from
// doubledeer), each artist checked against our catalog stock.
export function TrendsPanel({ trends, limit = 20 }: { trends: PurchasingTrends; limit?: number }) {
  if (!trends.ok) {
    return (
      <div className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-hdr">
          <span className="panel-title">Trending in Indonesia</span>
        </div>
        <div className="panel-body cell-sub">{trends.reason}</div>
      </div>
    );
  }
  const rows = trends.rows.slice(0, limit);
  const gaps = trends.rows.filter((r) => r.status !== "in_stock").length;
  return (
    <div className="panel" style={{ marginBottom: 18 }}>
      <div className="panel-hdr">
        <span className="panel-title">Trending in Indonesia · purchasing</span>
        <span className="cell-sub">
          Spotify ID chart {trends.chartDate ?? "—"} · Google Trends {trends.trendsDate ?? "—"} · {gaps} of{" "}
          {trends.rows.length} artists not in stock or low (≤{LOW_STOCK})
        </span>
      </div>
      {rows.length === 0 ? (
        <div className="panel-body cell-sub">No chart data from doubledeer yet.</div>
      ) : (
        <div className="atable-wrap">
          <table className="atable">
            <thead>
              <tr>
                <th className="t-right">#</th>
                <th>Artist</th>
                <th>Top track</th>
                <th className="t-right">Move</th>
                <th className="t-right">Search</th>
                <th className="t-right">Available</th>
                <th>Ours</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.artist}>
                  <td className="t-right mono">{r.bestPosition}</td>
                  <td className="t-ink">
                    {r.artist}
                    {r.tracks > 1 && <span className="cell-sub"> · {r.tracks} tracks</span>}
                  </td>
                  <td className="cell-sub">{r.topTrack}</td>
                  <td className="t-right">{move(r.bestPosition, r.previousPosition)}</td>
                  <td className="t-right mono">{r.searchInterest ?? "—"}</td>
                  <td className="t-right mono t-ink">{r.status === "not_carried" ? "—" : r.available}</td>
                  <td className="cell-sub">
                    {r.releases.length
                      ? r.releases
                          .slice(0, 2)
                          .map((x) => `${x.title} (${x.available})`)
                          .join(" · ") + (r.releases.length > 2 ? ` +${r.releases.length - 2}` : "")
                      : "—"}
                  </td>
                  <td>
                    <span className={STATUS[r.status].cls}>{STATUS[r.status].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {trends.demand.length > 0 && (
        <div className="panel-body cell-sub">
          Search demand:{" "}
          {trends.demand
            .slice(0, 6)
            .map((d) => `${d.keyword} ${d.interest}`)
            .join(" · ")}
        </div>
      )}
    </div>
  );
}
