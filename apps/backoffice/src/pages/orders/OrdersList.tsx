import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ORDER_STATUSES,
  getOrders,
  getOrdersSummary,
  type OrderRow,
  type OrderStatus,
  type OrdersSummary,
} from '../../api/ops';
import { ORDER_STATUS, OrderStatusPill as StatusPill } from '../../components/ui/OrderStatus';
import { NewOrderSheet } from './NewOrderSheet';
import { WebOrders } from '../web-orders/WebOrders';
import { getWebOrders } from '../../api/webOrders';
import { ChannelTag, PageHeader, TableFoot } from '../../components/ui/Page';
import { fmtNum, fmtRp, fmtRpShort } from '../../lib/idFormat';

/* mockup-orders.html — MF retail view. Status is derived server-side from the
   two DealPOS fields (payment + fulfilment); marketplace placeholder customers
   ("TikTok", "Shopee") are remapped to their channel, so those orders carry a
   channel, and no customer until staff fill in the buyer on the order page. */

const LIMIT = 10; // mockup: 10 rows per page

type StatusKey = 'all' | OrderStatus | 'toShip' | 'review';
/** Status rail order (mockup-orders). */
const STATUS_TABS: OrderStatus[] = [...ORDER_STATUSES];
/** Summary cards that cover several statuses filter by the first one. */
const GROUPS: Partial<Record<StatusKey, OrderStatus[]>> = {
  toShip: ['processing', 'packed'],
  review: ['returned', 'cancelled'],
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`;
};
const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  const date = fmtDay(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${date} · ${time}`;
};

/** Customer cell: buyer name + email (or phone). DealPOS
 *  does not know the buyer of a marketplace order: say the name is missing,
 *  never show the platform as if it were a person. */
function Customer({ o, compact = false }: { o: OrderRow; compact?: boolean }) {
  const name = o.customerName?.trim();
  const sub = o.marketplace
    ? 'open the order to add it'
    : name
      ? o.customerEmail || o.customerMobile || 'no contact on file'
      : 'walk-in · POS';
  const ship = o.courier || o.trackingNo ? [o.courier, o.trackingNo].filter(Boolean).join(' · ') : null;
  return (
    <span className="flex flex-col gap-0.5 min-w-0">
      <span className={`${compact ? 'font-medium' : ''} text-small truncate ${name ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
        {name || (o.marketplace ? 'Buyer name missing' : 'Walk-in')}
      </span>
      <span className="text-micro text-[var(--text-muted)] truncate">{ship ? `${sub} · ${ship}` : sub}</span>
    </span>
  );
}

const exportCsv = (rows: OrderRow[]) => {
  const head = ['Order no.', 'Customer', 'Email', 'Channel', 'Items', 'Total (IDR)', 'Date', 'Status', 'Payment', 'Fulfilment'];
  const esc = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const body = rows.map(o =>
    [o.number, o.customerName ?? '', o.customerEmail ?? '', o.channel ?? '', o._count?.lines ?? '', Number(o.amount), o.date, o.status ?? '', o.paymentStatus ?? '', o.fulfillment ?? '']
      .map(esc).join(','),
  );
  const blob = new Blob([[head.map(esc).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

export function OrdersList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  /** "website" = the storefront queue (formerly the Web orders page): confirm or cancel orders there. */
  const view: 'retail' | 'website' = params.get('tab') === 'website' ? 'website' : 'retail';
  const showView = (v: 'retail' | 'website') => setParams(v === 'website' ? { tab: 'website' } : {}, { replace: true });
  const [webPending, setWebPending] = useState<number | null>(null);
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusKey>('all');
  const [channel, setChannel] = useState('');
  const [summary, setSummary] = useState<OrdersSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    getWebOrders({ limit: 1 }).then(r => setWebPending(r.pending)).catch(() => setWebPending(null));
  }, [view, reload]);

  // Status counts follow search + channel; channel chips follow search only.
  useEffect(() => {
    getOrdersSummary({ q: q || undefined, channel: channel || undefined })
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [q, channel, reload]);

  useEffect(() => {
    setLoading(true);
    getOrders({
      q: q || undefined,
      channel: channel || undefined,
      status: status === 'all' ? undefined : GROUPS[status]?.[0] ?? (status as OrderStatus),
      page,
      limit: LIMIT,
    })
      .then(r => { setRows(r.data); setTotal(r.total); })
      .catch(() => { setRows([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, [q, channel, status, page, reload]);

  const by = summary?.byStatus;
  const count = (k: StatusKey) =>
    k === 'all' ? summary?.total : GROUPS[k] ? GROUPS[k]!.reduce((t, x) => t + (by?.[x].orders ?? 0), 0) : by?.[k as OrderStatus].orders;
  const pick = (k: StatusKey) => { setStatus(k); setPage(1); };

  const n = (k: OrderStatus) => by?.[k].orders ?? 0;
  const cards: Array<{ key: StatusKey; label: string; dot: string; value: number | undefined; meta: React.ReactNode }> = [
    {
      key: 'pending', label: 'Pending', dot: 'var(--warning)', value: by?.pending.orders,
      meta: <><span className="font-medium text-[var(--text-primary)]">{fmtRpShort(by?.pending.amount)}</span> awaiting action</>,
    },
    {
      key: 'toShip', label: 'To ship', dot: 'var(--info)', value: by ? n('processing') + n('packed') : undefined,
      meta: <><span className="font-medium text-[var(--text-primary)]">{fmtNum(n('packed'))}</span> packed · <span className="font-medium text-[var(--text-primary)]">{fmtNum(n('processing'))}</span> processing</>,
    },
    {
      key: 'shipped', label: 'In transit', dot: 'var(--info)', value: by?.shipped.orders,
      meta: <><span className="font-medium text-[var(--text-primary)]">{fmtNum(summary?.activeCouriers)}</span> {summary?.activeCouriers === 1 ? 'courier' : 'couriers'} active</>,
    },
    {
      key: 'review', label: 'Needs review', dot: 'var(--danger)', value: by ? n('returned') + n('cancelled') : undefined,
      meta: <><span className="font-medium text-[var(--text-primary)]">{fmtNum(n('returned'))}</span> returned · <span className="font-medium text-[var(--text-primary)]">{fmtNum(n('cancelled'))}</span> cancelled</>,
    },
  ];

  const channels = summary?.channels ?? [];
  const chanTotal = channels.reduce((t, c) => t + c.orders, 0);

  return (
    <div>
      <PageHeader
        title="Orders"
        sub="Unified inbox — MF retail, Peers ticket sales and Dealer POS sales, kept separate"
        actions={
          <div className="flex items-center gap-2.5">
          <button
            onClick={() => exportCsv(rows)}
            disabled={rows.length === 0}
            className="flex items-center gap-1.5 px-[13px] py-2 rounded-[6px] border border-[var(--border)] text-small font-medium text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] disabled:opacity-40 transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={1.6}><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            Export
          </button>
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] text-small font-medium hover:opacity-90 transition-opacity"
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            New order
          </button>
          </div>
        }
      />

      {/* Order type view tabs — partner streams stay in their own module views */}
      <div role="tablist" aria-label="Order type" className="inline-flex gap-0.5 bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px] p-[3px] mb-4 max-w-full overflow-x-auto">
        {([
          { key: 'retail', label: 'MF retail', n: summary?.total },
          { key: 'website', label: 'Website', n: webPending, hint: 'awaiting payment' },
        ] as const).map(t => {
          const on = view === t.key;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={on}
              onClick={() => showView(t.key)}
              title={'hint' in t ? `${t.n ?? 0} ${t.hint}` : undefined}
              className={`inline-flex items-center gap-[7px] text-small font-medium px-3.5 py-1.5 rounded-[6px] whitespace-nowrap transition-colors ${
                on ? 'bg-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
              {t.n != null && (t.key === 'retail' || t.n > 0) && <span className="text-micro opacity-75 [font-variant-numeric:tabular-nums]">{fmtNum(t.n)}</span>}
            </button>
          );
        })}
        <Link to="/sales?tab=peers" role="tab" aria-selected={false} className="inline-flex items-center gap-[7px] text-small font-medium px-3.5 py-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] whitespace-nowrap">
          Peers · tickets
        </Link>
        <Link to="/sales?tab=dealers" role="tab" aria-selected={false} className="inline-flex items-center gap-[7px] text-small font-medium px-3.5 py-1.5 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] whitespace-nowrap">
          Dealers · POS
        </Link>
      </div>

      {view === 'website' ? <WebOrders embedded onChanged={() => setReload(r => r + 1)} /> : (
      <div className="grid grid-cols-[210px_1fr] gap-4 items-start max-[1100px]:grid-cols-1">
        {/* Summary counters */}
        <div className="flex flex-col gap-2 max-[1100px]:grid max-[1100px]:grid-cols-4 max-[1100px]:gap-2.5 max-md:grid-cols-2">
          {cards.map(c => {
            const on = status === c.key;
            return (
              <button
                key={c.label}
                onClick={() => pick(c.key)}
                className={`text-left w-full rounded-[8px] border px-3.5 py-[13px] transition-colors ${
                  on ? 'border-[var(--accent)] bg-[var(--bg-overlay)]' : 'border-[var(--border)] bg-[var(--bg-surface)] hover:border-[var(--text-muted)]'
                }`}
              >
                <span className="flex items-center gap-[7px] mb-2">
                  <span className="w-[7px] h-[7px] rounded-full flex-shrink-0" style={{ background: c.dot }} />
                  <span className="text-micro font-medium uppercase tracking-[0.04em] text-[var(--text-muted)]">{c.label}</span>
                </span>
                <span className="block text-h1 font-medium leading-none tracking-[-0.02em] text-[var(--text-primary)] [font-variant-numeric:tabular-nums]">
                  {c.value == null ? '—' : fmtNum(c.value)}
                </span>
                <span className="block text-micro text-[var(--text-secondary)] mt-1.5">{c.meta}</span>
              </button>
            );
          })}
        </div>

        {/* Main column */}
        <div className="min-w-0">
          {/* Toolbar: status pills, search, channel chips */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px] px-3.5 py-3 mb-3.5">
            <div className="flex items-center gap-3 flex-wrap">
              <div role="tablist" aria-label="Filter by status" className="flex gap-1 flex-wrap">
                {(['all', ...STATUS_TABS] as StatusKey[]).map(k => {
                  const on = status === k;
                  const n = count(k);
                  return (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={on}
                      onClick={() => pick(k)}
                      className={`inline-flex items-center gap-[7px] text-meta font-medium px-3 py-1.5 rounded-full border transition-colors ${
                        on ? 'border-[var(--accent)] text-[var(--text-primary)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
                    >
                      {k !== 'all' && <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: ORDER_STATUS[k as OrderStatus].color }} />}
                      {k === 'all' ? 'All' : ORDER_STATUS[k as OrderStatus].label}
                      <span className={`text-micro [font-variant-numeric:tabular-nums] ${on ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'}`}>
                        {n == null ? '…' : fmtNum(n)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex-1" />
              <div className="flex items-center gap-2 bg-[var(--bg-overlay)] border border-[var(--border)] rounded-[6px] px-3 py-1.5 min-w-[200px] max-w-[280px] flex-1">
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-[var(--text-muted)] flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                <input
                  className="bg-transparent text-meta outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)] w-full"
                  placeholder="Order no. or customer…"
                  value={q}
                  onChange={e => { setQ(e.target.value); setPage(1); }}
                />
              </div>
            </div>
            <div className="flex items-center gap-2 mt-3 pt-3 border-t border-[var(--border)] flex-wrap">
              <span className="text-micro font-medium uppercase tracking-[0.04em] text-[var(--text-muted)] mr-0.5">Channel</span>
              {[{ channel: '', orders: chanTotal }, ...channels].map(c => {
                const on = channel === c.channel;
                return (
                  <button
                    key={c.channel || 'all'}
                    onClick={() => { setChannel(c.channel); setPage(1); }}
                    className={`inline-flex items-center gap-1.5 text-micro px-[11px] py-1 rounded-full border transition-colors ${
                      on
                        ? 'border-[var(--accent)] text-[var(--text-primary)] bg-[var(--bg-overlay)]'
                        : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {c.channel || 'All'}
                    <span className="text-[var(--text-muted)] [font-variant-numeric:tabular-nums]">{fmtNum(c.orders)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table (desktop) */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px] overflow-hidden max-md:hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[820px]">
                <thead>
                  <tr>
                    {['Order no.', 'Customer', 'Channel', 'Items', 'Total', 'Date', 'Status', ''].map((h, i) => (
                      <th
                        key={h || i}
                        className={`text-micro uppercase tracking-[0.04em] text-[var(--text-muted)] font-semibold px-4 pt-3 pb-2.5 whitespace-nowrap ${i === 3 || i === 4 ? 'text-right' : 'text-left'}`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr><td colSpan={8} className="px-4 py-10 border-t border-[var(--border)] text-center text-meta text-[var(--text-faint)]">Loading…</td></tr>
                  )}
                  {!loading && rows.length === 0 && (
                    <tr><td colSpan={8} className="px-4 py-10 border-t border-[var(--border)] text-center text-meta text-[var(--text-faint)]">No orders match.</td></tr>
                  )}
                  {!loading && rows.map(o => (
                    <tr key={o.id} onClick={() => navigate(`/orders/${o.id}`)} className="cursor-pointer [&:hover>td]:bg-[var(--bg-overlay)]">
                      <td className="px-4 py-[13px] border-t border-[var(--border)] text-meta font-medium text-[var(--text-primary)] whitespace-nowrap [font-variant-numeric:tabular-nums]">{o.number}</td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)] max-w-[240px]"><Customer o={o} /></td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)]"><ChannelTag channel={o.channel} /></td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)] text-meta text-right text-[var(--text-secondary)] [font-variant-numeric:tabular-nums]">{o._count?.lines ?? '—'}</td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)] text-small font-medium text-right text-[var(--text-primary)] whitespace-nowrap [font-variant-numeric:tabular-nums]">{fmtRp(Number(o.amount))}</td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)] text-meta text-[var(--text-muted)] whitespace-nowrap [font-variant-numeric:tabular-nums]">{fmtWhen(o.date)}</td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)]"><StatusPill status={o.status} /></td>
                      <td className="px-4 py-[13px] border-t border-[var(--border)] text-right text-[var(--text-faint)]">
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 inline" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TableFoot page={page} limit={LIMIT} total={total} noun="orders" onPage={setPage} />
          </div>

          {/* Cards (mobile) */}
          <div className="hidden max-md:flex flex-col gap-2.5">
            {loading && <p className="py-8 text-center text-meta text-[var(--text-faint)]">Loading…</p>}
            {!loading && rows.length === 0 && <p className="py-8 text-center text-meta text-[var(--text-faint)]">No orders match.</p>}
            {!loading && rows.map(o => (
              <Link key={o.id} to={`/orders/${o.id}`} className="block bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-meta font-medium text-[var(--text-primary)] [font-variant-numeric:tabular-nums]">{o.number}</span>
                    <ChannelTag channel={o.channel} />
                  </div>
                  <StatusPill status={o.status} />
                </div>
                <div className="mt-2.5"><Customer o={o} compact /></div>
                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-[var(--border)]">
                  {[
                    ['Items', String(o._count?.lines ?? '—')],
                    ['Date', fmtDay(o.date)],
                    ['Total', fmtRp(Number(o.amount))],
                  ].map(([k, v], i) => (
                    <div key={k} className={i === 2 ? 'text-right' : ''}>
                      <span className="block text-micro uppercase tracking-[0.04em] text-[var(--text-muted)] font-semibold">{k}</span>
                      <span className="block text-meta text-[var(--text-primary)] mt-0.5 [font-variant-numeric:tabular-nums]">{v}</span>
                    </div>
                  ))}
                </div>
              </Link>
            ))}
            <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px]">
              <TableFoot page={page} limit={LIMIT} total={total} noun="orders" onPage={setPage} />
            </div>
          </div>
        </div>
      </div>
      )}
      {adding && (
        <NewOrderSheet
          onClose={() => setAdding(false)}
          onCreated={id => { setReload(r => r + 1); navigate(`/orders/${id}`); }}
        />
      )}
    </div>
  );
}
