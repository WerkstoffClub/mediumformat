import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  channelLabel, fmtDate, fmtIdr, getOrder, setOrderBuyer, setOrderTracking,
  type OrderDetail as Order, type OrderTracking, type TrackingStage,
} from '../../api/ops';
import { ChannelTag, Panel, tdCls, thCls } from '../../components/ui/Page';
import { OrderStatusPill } from '../../components/ui/OrderStatus';
import { errMsg, inputCls } from '../../components/ui/Drawer';
import { ReleaseCover } from '../../components/ui/Cover';
import { ReceiptModal, type ReceiptData } from '../../components/ui/Receipt';
import { STORE_ADDRESS } from '../../lib/store';
import { setWebOrderStatus, type WebOrderStatus } from '../../api/webOrders';
import { voidPosSale } from '../../api/posSales';
import { useAuth } from '../../hooks/useAuth';
import { isAdmin } from '../../lib/roles';
import { EditOrderSheet } from './EditOrderSheet';

const fmtTime = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const fmtStamp = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '—';

const fmtFormat = (f?: string | null) =>
  f ? f.replace('TWO_', '2×').replace('THREE_', '3×').replace('TWELVE_INCH', '12"').replace('SEVEN_INCH', '7"').replace('_', ' ') : null;

const MARKETPLACE_STEPS = ['Placed', 'Packed', 'Shipped', 'Delivered', 'Settled'] as const;

/** Step-by-step lifecycle for marketplace/shipping orders (mockup-order-detail).
 *  Marketplace flow: pack → ship → deliver → platform settles the payout.
 *  Every state is inferred from real DealPOS fields (fulfillment + payment). */
function LifecycleStepper({ order }: { order: Order }) {
  if (order.fulfillment === 'Returned') {
    return (
      <div className="bg-[var(--bg-surface)] border border-[var(--danger)] rounded-[8px] px-4 py-3 flex items-center gap-2 text-small text-[var(--danger)]">
        <svg viewBox="0 0 24 24" className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>
        Order returned — reversed in DealPOS.
      </div>
    );
  }
  const paid = order.paymentStatus === 'Paid';
  const sent = order.fulfillment === 'Sent';
  const partial = order.fulfillment === 'Partial';
  const t = order.tracking;
  let reached = 0;              // Placed always done
  if (partial) reached = 1;     // Packed
  if (sent) reached = 2;        // Shipped (handed to courier)
  // MF tracking (packed / shipped / delivered) when staff recorded it
  if (t) reached = Math.max(reached, t.stage === 'PACKED' ? 1 : t.stage === 'SHIPPED' ? 2 : 3);
  if (paid && (order.source !== 'mf' || t?.stage === 'DELIVERED' || order.webStatus === 'COMPLETED')) reached = 4;
  const stamp = [null, t?.packedAt, t?.shippedAt, t?.deliveredAt];
  const subtitle = (i: number, done: boolean, current: boolean): string => {
    if (i === 0) return fmtTime(order.created ?? order.date);
    if (done && stamp[i]) return fmtTime(stamp[i]);
    if (i === 4 && paid) return fmtTime(order.payments[0]?.date ?? order.date);
    return done ? '✓' : current ? 'in progress' : '—';
  };
  const fill = (reached / (MARKETPLACE_STEPS.length - 1)) * 100;
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-[8px] px-6 py-5">
      <div className="relative flex items-start justify-between">
        <div className="absolute left-0 right-0 top-[13px] h-[1.5px] bg-[var(--border)]" />
        <div className="absolute left-0 top-[13px] h-[1.5px] bg-[var(--accent)] transition-all" style={{ width: `${fill}%` }} />
        {MARKETPLACE_STEPS.map((label, i) => {
          const done = i <= reached;
          const current = i === reached + 1;
          return (
            <div key={label} className="relative z-[2] flex flex-col items-center gap-2 flex-1">
              <span className={`w-[26px] h-[26px] rounded-full border-[1.5px] flex items-center justify-center ${
                done ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-text)]'
                  : current ? 'border-[var(--info)] text-[var(--info)] bg-[var(--info-t)]'
                    : 'border-[var(--border)] text-[var(--text-muted)] bg-[var(--bg-surface)]'}`}>
                {done
                  ? <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  : <span className="w-1.5 h-1.5 rounded-full bg-current" />}
              </span>
              <span className={`text-meta font-medium text-center whitespace-nowrap ${done || current ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>{label}</span>
              <span className="text-micro text-[var(--text-muted)] whitespace-nowrap">{subtitle(i, done, current)}</span>
            </div>
          );
        })}
      </div>
      {order.paymentStatus === 'Unpaid' && order.source !== 'mf' && (
        <p className="text-micro text-[var(--warning)] mt-3">Awaiting settlement — {order.channel ?? (channelLabel(order.tag) || 'the marketplace')} pays out on its own schedule.</p>
      )}
    </div>
  );
}

/** DealPOS discounts each line; register sales and MF orders discount the whole order. */
const orderDiscount = (order: Order) =>
  order.source === 'mf' || order.source === 'pos'
    ? Number(order.discountTotal ?? 0)
    : order.lines.reduce((sum, l) => sum + Number(l.discountAmount ?? 0), 0);

/** Map an order onto the shared receipt shape. KLN is non-PKP: no PPN is added or broken out. */
function buildReceipt(order: Order, isWalkIn: boolean): ReceiptData {
  const subtotal = order.lines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0);
  const discount = orderDiscount(order);

  const summary: ReceiptData['summary'] = [{ label: 'Subtotal', value: subtotal }];
  if (discount > 0) summary.push({ label: 'Discount', value: discount, kind: 'discount' });

  const payment: ReceiptData['payment'] = order.payments.length
    ? order.payments.map(p => ({ label: 'Payment', value: p.method }))
    : [{ label: 'Payment', value: order.paymentStatus === 'Unpaid' ? 'Awaiting settlement' : 'Paid' }];
  payment.push({ label: 'Channel', value: order.channel ?? (channelLabel(order.tag) || 'POS') });

  return {
    address: [STORE_ADDRESS[0], STORE_ADDRESS[1], `${STORE_ADDRESS[2]} · ${order.outlet ?? 'MF Store'}`],
    number: order.number,
    datetime: fmtStamp(order.date),
    customer: isWalkIn ? undefined : order.customerName || undefined,
    lines: order.lines.map(l => ({
      name: l.name,
      meta: [fmtFormat(l.release?.format), l.code, `×${Number(l.quantity)}`].filter(Boolean).join(' · '),
      amount: Number(l.sales ?? Number(l.price) * Number(l.quantity)),
    })),
    summary,
    total: Number(order.amount),
    payment,
    footer: ['Terima kasih — thank you', 'Goods sold are not returnable · Keep this receipt'],
  };
}

const STAGES: Array<{ key: TrackingStage; label: string }> = [
  { key: 'PACKED', label: 'Packed' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'DELIVERED', label: 'Delivered' },
];

/** Packing & shipping progress — MF data (DealPOS only knows sent/unsent). */
function TrackingPanel({ order, onSaved }: { order: Order; onSaved: (t: OrderTracking | null) => void }) {
  const t = order.tracking;
  const [stage, setStage] = useState<TrackingStage | null>(t?.stage ?? null);
  const [courier, setCourier] = useState(t?.courier ?? '');
  const [trackingNo, setTrackingNo] = useState(t?.trackingNo ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = stage !== (t?.stage ?? null) || courier !== (t?.courier ?? '') || trackingNo !== (t?.trackingNo ?? '');

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const saved = await setOrderTracking(order.id, { stage, courier, trackingNo });
      onSaved(saved);
      setMsg({ ok: true, text: 'Saved.' });
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e, 'Could not save.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Fulfilment" note={t ? `updated ${fmtTime(t.shippedAt && t.stage !== 'PACKED' ? (t.deliveredAt ?? t.shippedAt) : t.packedAt)}` : 'not tracked yet'}>
      <div className="p-3.5 space-y-3">
        <div className="grid grid-cols-3 gap-1.5">
          {STAGES.map(s => {
            const on = stage === s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setStage(on ? null : s.key)}
                className={`text-meta font-medium py-1.5 rounded-[6px] border transition-colors ${
                  on ? 'bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)]'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-micro uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">Courier</span>
            <input className={inputCls} value={courier} onChange={e => setCourier(e.target.value)} placeholder="JNE, SiCepat, GoSend…" />
          </label>
          <label className="block">
            <span className="block text-micro uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">Tracking no.</span>
            <input className={`${inputCls} font-mono`} value={trackingNo} onChange={e => setTrackingNo(e.target.value)} />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-micro flex-1 ${msg ? (msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]') : 'text-[var(--text-muted)]'}`}>
            {msg?.text ?? 'Click a stage again to clear it.'}
          </span>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={save}
            className="text-meta px-3 py-1.5 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] font-semibold disabled:opacity-40"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Panel>
  );
}

/** Next steps for an MF order (website / back-office): confirm payment, finish, or cancel (void → stock back). */
const MF_ACTIONS: Record<WebOrderStatus, Array<{ to: WebOrderStatus; label: string }>> = {
  PENDING: [{ to: 'PAID', label: 'Confirm payment' }, { to: 'CANCELLED', label: 'Cancel (void)' }],
  PAID: [{ to: 'COMPLETED', label: 'Mark completed' }, { to: 'CANCELLED', label: 'Cancel (void)' }],
  SHIPPED: [{ to: 'COMPLETED', label: 'Mark completed' }],
  COMPLETED: [],
  CANCELLED: [],
};

/** Status actions + admin edit for orders MF owns. DealPOS invoices are a read-only mirror. */
function OrderActions({ order, onChanged, onEdit }: { order: Order; onChanged: () => void; onEdit: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const admin = isAdmin(user);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); onChanged(); } catch (e) { setErr(errMsg(e, 'Could not update the order.')); } finally { setBusy(false); }
  };

  const mfStatus = order.source === 'mf' ? order.webStatus : undefined;
  const actions = mfStatus ? MF_ACTIONS[mfStatus] : [];
  const posOpen = order.source === 'pos' && (order.posStatus === 'PAID' || order.posStatus === 'PENDING');
  const editable = admin && ((order.source === 'mf' && mfStatus !== 'CANCELLED') || posOpen);

  const move = (to: WebOrderStatus) => {
    const q = to === 'CANCELLED'
      ? `Cancel (void) ${order.number}? Its items go back into stock. This cannot be undone.`
      : to === 'PAID' ? `Confirm that ${order.number} is paid (${fmtIdr(order.amount)})?` : null;
    if (q && !window.confirm(q)) return;
    void run(() => setWebOrderStatus(order.id, to));
  };
  const voidSale = () => {
    if (!window.confirm(`Void ${order.number}? Its items go back into stock. This cannot be undone.`)) return;
    void run(() => voidPosSale(order.id));
  };

  if (!actions.length && !posOpen && !editable) return null;
  const danger = 'flex items-center px-3 py-[7px] rounded-[6px] border border-[var(--border)] text-meta font-medium text-[var(--danger)] hover:bg-[var(--danger-t)] disabled:opacity-50 transition-colors';
  const primary = 'flex items-center px-3 py-[7px] rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] text-meta font-semibold hover:opacity-90 disabled:opacity-50';
  const ghost = 'flex items-center px-3 py-[7px] rounded-[6px] border border-[var(--border)] text-meta font-medium text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] disabled:opacity-50 transition-colors';
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2 flex-wrap justify-end">
        {editable && <button type="button" className={ghost} disabled={busy} onClick={onEdit}>Edit</button>}
        {actions.map(a => (
          <button key={a.to} type="button" disabled={busy} onClick={() => move(a.to)} className={a.to === 'CANCELLED' ? danger : primary}>
            {a.label}
          </button>
        ))}
        {posOpen && (
          <button
            type="button"
            disabled={busy || order.paidOnline}
            title={order.paidOnline ? 'Paid through Xendit: refund it in the Xendit dashboard first.' : undefined}
            onClick={voidSale}
            className={danger}
          >
            Void sale
          </button>
        )}
      </div>
      {err && <p role="alert" className="text-micro text-[var(--danger)] max-w-[320px] text-right">{err}</p>}
    </div>
  );
}

/** Who bought a marketplace order. DealPOS books these to the platform, so staff
 *  copy the name from Seller Center. */
function BuyerForm({ order, onSaved }: { order: Order; onSaved: () => void }) {
  const [name, setName] = useState(order.customerName ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const value = name.trim();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await setOrderBuyer(order.id, value || null);
      setMsg({ ok: true, text: 'Saved.' });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: errMsg(err, 'Could not save the buyer.') });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-2.5">
      <label className="block">
        <span className="block text-micro uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">Buyer name</span>
        <input className={inputCls} value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="As shown in Seller Center" />
      </label>
      <div className="flex items-center gap-2 mt-2">
        <span role="status" className={`text-micro flex-1 ${msg ? (msg.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]') : 'text-[var(--text-muted)]'}`}>
          {msg?.text ?? `DealPOS only says ${order.channel ?? 'marketplace'}.`}
        </span>
        <button
          type="submit"
          disabled={saving || value === (order.customerName ?? '') || value.length === 1}
          className="text-meta px-3 py-1.5 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] font-semibold disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

export function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (id) getOrder(id).then(setOrder).catch(() => setError(true));
  }, [id]);

  if (error) return <p className="text-meta text-[var(--danger)]">Order not found.</p>;
  if (!order) return <p className="text-meta text-[var(--text-faint)]">Loading…</p>;

  const mf = order.source === 'mf';
  const pos = order.source === 'pos';
  const isWalkIn = pos || !mf && !order.buyerEditable && (!order.tag || /normal|offline|pos|store/i.test(order.tag));
  const reload = () => { if (id) getOrder(id).then(setOrder).catch(() => {}); };
  const trackable = !isWalkIn || Boolean(order.tracking);
  const closed = order.status === 'returned' || order.status === 'cancelled' || (mf && order.webStatus === 'PENDING');
  const subtotal = order.lines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0);
  const discount = orderDiscount(order);
  const cogs = order.lines.reduce((sum, l) => sum + Number(l.cost ?? 0) * Number(l.quantity), 0);
  const margin = Number(order.amount) - cogs;
  const paid = order.payments.reduce((sum, p) => sum + Number(p.amount), 0);

  /* timeline from what actually happened: sale created → payments received */
  const events: Array<{ title: string; meta: string; ok: boolean }> = [
    {
      title: mf
        ? `Order entered — ${order.channel ?? 'back-office'}`
        : `Sale rung up${isWalkIn ? ' at the register' : ` on ${channelLabel(order.channel ?? order.tag)}`}`,
      meta: fmtTime(order.created ?? order.date),
      ok: true,
    },
    ...order.payments.map(p => ({
      title: `Payment received — ${p.method}`,
      meta: `${fmtIdr(p.amount)} · ${fmtTime(p.date)}`,
      ok: true,
    })),
    ...(order.paymentStatus === 'Unpaid'
      ? [mf
          ? { title: 'Awaiting payment', meta: 'confirm the payment here once the transfer lands', ok: false }
          : pos
          ? { title: 'Awaiting payment', meta: 'the customer has not paid at the register yet', ok: false }
          : { title: 'Awaiting settlement', meta: 'marketplace pays out on its own schedule', ok: false }]
      : []),
    ...(order.tracking?.packedAt ? [{ title: 'Packed', meta: fmtTime(order.tracking.packedAt), ok: true }] : []),
    ...(order.tracking?.shippedAt
      ? [{ title: `Shipped${order.tracking.courier ? ` — ${order.tracking.courier}` : ''}`, meta: [order.tracking.trackingNo, fmtTime(order.tracking.shippedAt)].filter(Boolean).join(' · '), ok: true }]
      : []),
    ...(order.tracking?.deliveredAt ? [{ title: 'Delivered', meta: fmtTime(order.tracking.deliveredAt), ok: true }] : []),
  ];

  return (
    <div className="space-y-4 max-w-5xl">
      {/* header — number + state on the left, the total figure leads on the right */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-micro text-[var(--text-muted)] mb-1.5">
            <Link to="/orders" className="hover:text-[var(--text-primary)]">Orders</Link>
            <span className="text-[var(--text-faint)]">/</span>
            <span className="font-mono text-[var(--text-secondary)]">{order.number}</span>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-h1 font-semibold tracking-[-0.04em] leading-8 text-[var(--text-primary)] font-mono">{order.number}</h1>
            <ChannelTag channel={order.channel ?? order.tag ?? 'POS'} />
            <OrderStatusPill status={order.status} />
          </div>
          <p className="text-small text-[var(--text-muted)] mt-1">
            {fmtDate(order.date)} · {mf ? 'entered in Medium Format' : order.outlet ?? 'MF Store'} · {mf ? (order.fulfilment === 'PICKUP' ? 'pick up in store' : 'to ship') : isWalkIn ? 'in-store sale' : 'marketplace order'}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2.5">
          <div className="text-right">
            <p className="text-micro uppercase tracking-[0.08em] text-[var(--text-muted)]">Order total</p>
            <p className="font-mono text-h1 font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-none mt-1.5">{fmtIdr(order.amount)}</p>
          </div>
          <OrderActions order={order} onChanged={reload} onEdit={() => setEditing(true)} />
          <button
            onClick={() => setShowReceipt(true)}
            className="flex items-center gap-1.5 px-3 py-[7px] rounded-[6px] border border-[var(--border)] text-meta font-medium text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={1.6}><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>
            Receipt
          </button>
        </div>
      </div>

      {/* marketplace/shipping orders get the step-by-step lifecycle stepper */}
      {!isWalkIn && <LifecycleStepper order={order} />}

      <div className="grid grid-cols-[1.6fr_1fr] gap-4 max-md:grid-cols-1 items-start">
        {/* ── main column ── */}
        <div className="space-y-4">
          <Panel title="Items" note={`${order.lines.length} line${order.lines.length === 1 ? '' : 's'}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-[var(--bg-overlay)]">
                  {['Item', 'Qty', 'Price', 'Disc.', 'Net'].map(h => <th key={h} className={thCls}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {order.lines.map(line => (
                  <tr key={line.id} className="border-b border-[var(--border-sub)]">
                    <td className={tdCls}>
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-[6px] flex-shrink-0 overflow-hidden border border-[var(--border-sub)]">
                          <ReleaseCover imageUrl={line.release?.imageUrl} format={line.release?.format} />
                        </span>
                        <span className="min-w-0">
                          {line.release ? (
                            <Link to={`/inventory/${line.release.id}/edit`} className="block text-[var(--text-primary)] hover:underline truncate max-w-[280px]">{line.name}</Link>
                          ) : (
                            <span className="block text-[var(--text-primary)] truncate max-w-[280px]">{line.name}</span>
                          )}
                          {line.code && <span className="block font-mono text-micro text-[var(--text-muted)]">{line.code}</span>}
                        </span>
                      </span>
                    </td>
                    <td className={`${tdCls} font-mono text-right`}>{Number(line.quantity)}</td>
                    <td className={`${tdCls} font-mono text-right whitespace-nowrap`}>{fmtIdr(line.price)}</td>
                    <td className={`${tdCls} font-mono text-right whitespace-nowrap ${Number(line.discountAmount) > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-faint)]'}`}>
                      {Number(line.discountAmount) > 0 ? `−${fmtIdr(line.discountAmount)}` : '—'}
                    </td>
                    <td className={`${tdCls} font-mono text-right whitespace-nowrap text-[var(--text-primary)]`}>{fmtIdr(line.sales ?? line.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* totals — no shipping rows: this is an over-the-counter sale */}
            <div className="px-3.5 py-3 space-y-1.5 text-meta">
              <div className="flex justify-between text-[var(--text-secondary)]"><span>Subtotal</span><span className="font-mono">{fmtIdr(subtotal)}</span></div>
              {discount > 0 && <div className="flex justify-between text-[var(--warning)]"><span>Discount</span><span className="font-mono">−{fmtIdr(discount)}</span></div>}
              <div className="flex justify-between text-body font-semibold text-[var(--text-primary)] pt-1.5 border-t border-[var(--border-sub)]">
                <span>Total</span><span className="font-mono">{fmtIdr(order.amount)}</span>
              </div>
            </div>
          </Panel>

          <Panel title="Payment" note={order.paymentStatus ?? undefined}>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-[var(--bg-overlay)]">
                  {['Method', 'When', 'Amount'].map(h => <th key={h} className={thCls}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {order.payments.length === 0 && (
                  <tr><td colSpan={3} className={`${tdCls} text-[var(--text-faint)]`}>
                    No payment recorded — {mf ? 'confirm the payment above once it lands' : pos ? 'the sale was not paid' : isWalkIn ? 'check the register in DealPOS' : 'settles via the marketplace'}.
                  </td></tr>
                )}
                {order.payments.map(p => (
                  <tr key={p.id} className="border-b border-[var(--border-sub)] last:border-b-0">
                    <td className={`${tdCls} text-[var(--text-primary)]`}>{p.method}</td>
                    <td className={`${tdCls} text-[var(--text-muted)]`}>{fmtTime(p.date)}</td>
                    <td className={`${tdCls} font-mono text-right whitespace-nowrap text-[var(--text-primary)]`}>{fmtIdr(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {paid > 0 && paid < Number(order.amount) && (
              <p className="px-3.5 py-2 text-micro text-[var(--warning)]">Paid {fmtIdr(paid)} of {fmtIdr(order.amount)}.</p>
            )}
          </Panel>
        </div>

        {/* ── side column ── */}
        <div className="space-y-4">
          {trackable && !closed && <TrackingPanel key={order.tracking?.stage ?? 'none'} order={order} onSaved={reload} />}
          <Panel title="Customer">
            <div className="p-3.5">
              <p className="text-body font-medium text-[var(--text-primary)]">{order.customerName || (order.marketplace ? 'Buyer name missing' : 'Walk-in customer')}</p>
              {order.buyerEditable && <BuyerForm key={order.id} order={order} onSaved={reload} />}
              {(mf || pos) && (order.email || order.phone || order.address) && (
                <div className="mt-2 space-y-0.5 text-meta text-[var(--text-secondary)]">
                  {order.email && <p>{order.email}</p>}
                  {order.phone && <p className="[font-variant-numeric:tabular-nums]">{order.phone}</p>}
                  {order.address && <p className="text-[var(--text-muted)]">{order.address}</p>}
                </div>
              )}
              {mf && order.notes && <p className="mt-2 text-meta text-[var(--text-muted)] whitespace-pre-line">{order.notes}</p>}
              {!order.buyerEditable && <p className="text-micro text-[var(--text-muted)] mt-1">
                {order.customerName
                  ? <Link to={`/customers?q=${encodeURIComponent(order.customerName)}`} className="underline hover:text-[var(--text-primary)]">View profile →</Link>
                  : 'no account attached — paid at the counter'}
              </p>}
            </div>
          </Panel>

          <Panel title="Sale summary">
            <div className="p-3.5 space-y-2 text-meta">
              {[
                ['Channel', order.channel ?? (channelLabel(order.tag) || 'POS')],
                ['Outlet', mf ? 'Medium Format' : order.outlet ?? 'MF Store'],
                ['Items', String(order.lines.reduce((sum, l) => sum + Number(l.quantity), 0))],
                ['COGS', fmtIdr(cogs)],
                ['Margin', `${fmtIdr(margin)}${Number(order.amount) > 0 ? ` · ${((margin / Number(order.amount)) * 100).toFixed(1)}%` : ''}`],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <span className="text-[var(--text-muted)]">{label}</span>
                  <span className="font-mono text-right text-[var(--text-primary)]">{value}</span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Timeline">
            <div className="p-3.5 space-y-0">
              {events.map((ev, i) => (
                <div key={i} className="flex gap-3 pb-3.5 last:pb-0 relative">
                  {i < events.length - 1 && <span className="absolute left-[7px] top-4 bottom-0 w-px bg-[var(--border)]" />}
                  <span className={`w-[15px] h-[15px] rounded-full border-2 flex-shrink-0 mt-0.5 ${ev.ok ? 'bg-[var(--success-t)] border-[var(--success)]' : 'bg-[var(--warning-t)] border-[var(--warning)]'}`} />
                  <span className="min-w-0">
                    <span className="block text-small text-[var(--text-primary)] leading-tight">{ev.title}</span>
                    <span className="block text-micro text-[var(--text-muted)] mt-0.5">{ev.meta}</span>
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      {editing && <EditOrderSheet order={order} onClose={() => setEditing(false)} onSaved={reload} />}
      {showReceipt && (
        <ReceiptModal
          data={buildReceipt(order, isWalkIn)}
          primary={{ label: 'Done', onClick: () => setShowReceipt(false) }}
          onClose={() => setShowReceipt(false)}
          dismissible
        />
      )}
    </div>
  );
}
