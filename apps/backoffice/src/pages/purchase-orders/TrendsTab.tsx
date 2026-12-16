import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  getPurchasingTrends, suggestFromTrends,
  type PurchasingTrends, type StockStatus, type TrendRow, type TrendSuggestion,
} from '../../api/purchaseTrends';
import type { PoLine } from '../../api/purchaseOrders';
import { useAuth } from '../../hooks/useAuth';
import { EmptyRow, Widget } from '../../components/ui/Page';
import { PurchaseOrderDrawer } from './PurchaseOrderDrawer';

const SHOWN = 25;

/** Status pill tints follow the PO list (.st-*): colour is status only. */
const STATUS: Record<StockStatus, { label: string; tone: string }> = {
  not_carried: { label: 'Not carried', tone: 'info' },
  out: { label: 'Out of stock', tone: 'danger' },
  low: { label: 'Low', tone: 'warning' },
  in_stock: { label: 'In stock', tone: 'success' },
};

const btnSec = 'flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] border border-[var(--border)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors';
const btnPri = 'flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] text-[13px] font-medium hover:opacity-90 disabled:opacity-50 transition-opacity';
const th = 'px-4 pt-[11px] pb-[9px] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] text-left whitespace-nowrap';
const td = 'px-4 py-[11px] text-[13px] text-[var(--text-secondary)] align-middle';

const errText = (e: unknown) =>
  (isAxiosError(e) && (e.response?.data as { message?: string } | undefined)?.message) || 'Something went wrong. Try again.';

function StatusPill({ status }: { status: StockStatus }) {
  const { label, tone } = STATUS[status];
  return (
    <span
      className="inline-flex items-center gap-[5px] text-[11px] font-medium px-[9px] py-0.5 rounded-full whitespace-nowrap"
      style={{ background: `var(--${tone}-t)`, color: `var(--${tone})` }}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current flex-shrink-0" />
      {label}
    </span>
  );
}

function Move({ row }: { row: TrendRow }) {
  if (row.previousPosition == null) return <span className="text-[11px] text-[var(--text-muted)]">new</span>;
  const d = row.previousPosition - row.bestPosition;
  if (d === 0) return <span className="text-[var(--text-muted)]">=</span>;
  return <span className="font-mono tabular-nums">{d > 0 ? `▲${d}` : `▼${-d}`}</span>;
}

/** Purchase Orders → Trends: what's trending in Indonesia (doubledeer) against our stock, plus an AI
 *  buying assistant that drafts PO lines the buyer reviews in the normal PO drawer. */
export function TrendsTab() {
  const { user } = useAuth();
  const canSuggest = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const [trends, setTrends] = useState<PurchasingTrends | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<TrendSuggestion[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [draft, setDraft] = useState<PoLine[] | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(t => (t?.text === text ? null : t)), 5000);
  }, []);

  useEffect(() => {
    getPurchasingTrends().then(setTrends).catch(e => setLoadError(errText(e)));
  }, []);

  const suggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestFromTrends();
      setSuggestions(r.suggestions);
      setPicked(new Set(r.suggestions.map((_, i) => i)));
    } catch (e) {
      showToast('err', errText(e));
    } finally {
      setSuggesting(false);
    }
  };

  const openDraft = () => {
    const lines: PoLine[] = suggestions
      .filter((_, i) => picked.has(i))
      .map(s => ({ releaseId: s.releaseId, description: s.description, qtyOrdered: s.qtyOrdered, qtyReceived: 0, unitCostIdr: 0, totalIdr: 0 }));
    if (lines.length) setDraft(lines);
  };

  const ok = trends?.ok ? trends : null;
  const rows = ok ? (showAll ? ok.rows : ok.rows.slice(0, SHOWN)) : [];
  const gaps = ok ? ok.rows.filter(r => r.status !== 'in_stock').length : 0;
  const note = ok ? `Spotify ID ${ok.chartDate ?? '—'} · Google Trends ${ok.trendsDate ?? '—'}` : undefined;

  return (
    <div className="space-y-3.5">
      {toast && (
        <div
          role="status"
          className={`text-[13px] px-3 py-2 rounded-[6px] border ${
            toast.kind === 'ok'
              ? 'border-[var(--success)] bg-[var(--success-t)] text-[var(--success)]'
              : 'border-[var(--danger)] bg-[var(--danger-t)] text-[var(--danger)]'
          }`}
        >
          {toast.text}
        </div>
      )}

      <Widget
        title="Trending in Indonesia"
        note={note}
        actions={canSuggest && ok && ok.rows.length > 0 ? (
          <button onClick={suggest} disabled={suggesting} className={btnPri}>
            {suggesting ? 'Asking the buying assistant…' : 'Suggest PO lines'}
          </button>
        ) : undefined}
      >
        {ok && ok.rows.length > 0 && (
          <p className="px-4 pt-3 text-[12px] text-[var(--text-muted)]">
            <span className="font-mono tabular-nums">{gaps}</span> of <span className="font-mono tabular-nums">{ok.rows.length}</span> charting artists are not carried, out or low.
            {ok.demand.length > 0 && <> Search demand: {ok.demand.slice(0, 6).map(d => `${d.keyword} ${d.interest}`).join(' · ')}.</>}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={`${th} text-right`}>#</th>
                <th className={th}>Artist</th>
                <th className={th}>Top track</th>
                <th className={`${th} text-right`}>Move</th>
                <th className={`${th} text-right`}>Search</th>
                <th className={`${th} text-right`}>Stock</th>
                <th className={th}>Our releases</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {!trends && !loadError && <EmptyRow cols={8}>Loading…</EmptyRow>}
              {loadError && <EmptyRow cols={8}>{loadError}</EmptyRow>}
              {trends && !trends.ok && <EmptyRow cols={8}>{trends.reason}</EmptyRow>}
              {ok && ok.rows.length === 0 && <EmptyRow cols={8}>No chart data from doubledeer yet.</EmptyRow>}
              {rows.map(r => (
                <tr key={r.artist} className="border-b border-[var(--border-sub)] last:border-0">
                  <td className={`${td} text-right font-mono tabular-nums`}>{r.bestPosition}</td>
                  <td className={`${td} text-[var(--text-primary)] font-medium`}>
                    {r.artist}
                    {r.tracks > 1 && <span className="text-[var(--text-muted)] font-normal"> · {r.tracks} tracks</span>}
                  </td>
                  <td className={td}>{r.topTrack}</td>
                  <td className={`${td} text-right`}><Move row={r} /></td>
                  <td className={`${td} text-right font-mono tabular-nums`}>{r.searchInterest ?? '—'}</td>
                  <td className={`${td} text-right font-mono tabular-nums text-[var(--text-primary)]`}>{r.status === 'not_carried' ? '—' : r.stock}</td>
                  <td className={`${td} text-[12px]`}>
                    {r.releases.length
                      ? r.releases.slice(0, 2).map(x => `${x.title} (${x.format}, ${x.stock})`).join(' · ') +
                        (r.releases.length > 2 ? ` +${r.releases.length - 2}` : '')
                      : '—'}
                  </td>
                  <td className={td}><StatusPill status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {ok && ok.rows.length > SHOWN && (
          <div className="px-4 py-2.5 border-t border-[var(--border-sub)]">
            <button onClick={() => setShowAll(v => !v)} className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              {showAll ? 'Show top 25' : `Show all ${ok.rows.length}`}
            </button>
          </div>
        )}
      </Widget>

      {suggestions.length > 0 && (
        <Widget
          title="Buying assistant · suggested lines"
          note="AI draft — check every line"
          actions={
            <button onClick={openDraft} disabled={picked.size === 0} className={btnSec}>
              Open {picked.size} as draft PO
            </button>
          }
        >
          <ul className="divide-y divide-[var(--border-sub)]">
            {suggestions.map((s, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-2.5">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={picked.has(i)}
                  onChange={() => setPicked(prev => {
                    const next = new Set(prev);
                    if (next.has(i)) next.delete(i); else next.add(i);
                    return next;
                  })}
                  aria-label={`Include ${s.description}`}
                />
                <div className="min-w-0">
                  <p className="text-[13px] text-[var(--text-primary)]">
                    {s.description} <span className="font-mono tabular-nums text-[var(--text-muted)]">× {s.qtyOrdered}</span>
                    {s.releaseId && <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">restock</span>}
                  </p>
                  {s.reason && <p className="text-[12px] text-[var(--text-muted)]">{s.reason}</p>}
                </div>
              </li>
            ))}
          </ul>
          <p className="px-4 py-2.5 border-t border-[var(--border-sub)] text-[12px] text-[var(--text-muted)]">
            The draft PO opens with unit cost 0: add the supplier, fill in costs from the supplier's price list, then save.
          </p>
        </Widget>
      )}

      {draft && (
        <PurchaseOrderDrawer
          poId={null}
          initialLines={draft}
          initialNotes={`Drafted from Indonesia trends (Spotify ID chart ${ok?.chartDate ?? '—'}) by the buying assistant.`}
          onClose={() => setDraft(null)}
          onSaved={() => { setDraft(null); showToast('ok', 'Draft PO saved — find it under Purchase orders.'); }}
          onToast={showToast}
        />
      )}
    </div>
  );
}
