import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  channelColor, channelLabel, customerLabel, fmtDate, fmtIdr, fmtIdrCompact,
  deleteCustomer, getCustomerDetail, updateCustomer, type CustomerDetail,
} from '../../api/ops';
import { ENTRY_CHANNELS } from '../../components/ui/OrderStatus';
import { useAuth } from '../../hooks/useAuth';
import { isManager } from '../../lib/roles';
import { OrderStatusPill, SegmentBadge } from '../../components/ui/OrderStatus';
import { Segmented, errMsg, inputCls } from '../../components/ui/Drawer';

const ANIM_MS = 220;

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '—';

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex-1 min-w-0">
      <p className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">{label}</p>
      <p className="font-mono text-[18px] font-medium text-[var(--text-primary)] mt-1 truncate" title={title ?? value}>{value}</p>
    </div>
  );
}

export function CustomerDrawer({ customerId, onClose, onChanged }: {
  customerId: string; onClose: () => void; onChanged?: () => void;
}) {
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const { user } = useAuth();
  type Form = { name: string; email: string; phone: string; channel: string; notes: string };
  const [contact, setContact] = useState<Form | null>(null);

  async function save(input: Parameters<typeof updateCustomer>[1]) {
    if (!detail) return;
    setSaving(true);
    setSaveErr(null);
    try {
      setDetail(await updateCustomer(detail.id, input));
      setContact(null);
      onChanged?.();
    } catch (e) {
      setSaveErr(errMsg(e, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  }
  const setWholesale = (wholesale: boolean) => {
    if (detail && detail.wholesale !== wholesale) void save({ wholesale });
  };
  /** Only what changed is sent: a DealPOS customer's name is fixed (it links their history). */
  const saveForm = (form: Form) => {
    if (!detail) return;
    const input: Parameters<typeof updateCustomer>[1] = {};
    if (detail.source === 'mf' && form.name.trim() !== detail.name) input.name = form.name.trim();
    if (form.email !== (detail.email ?? '')) input.email = form.email.trim();
    if (form.phone !== (detail.mobile ?? '')) input.phone = form.phone.trim();
    if (detail.source === 'mf' && form.channel !== (detail.channel ?? '')) input.channel = form.channel;
    if (form.notes !== (detail.notes ?? '')) input.notes = form.notes;
    if (Object.keys(input).length === 0) { setContact(null); return; }
    void save(input);
  };
  const remove = async () => {
    if (!detail || !window.confirm(`Delete ${detail.name}? This cannot be undone.`)) return;
    setSaving(true);
    setSaveErr(null);
    try {
      await deleteCustomer(detail.id);
      onChanged?.();
      close();
    } catch (e) {
      setSaveErr(errMsg(e, 'Could not delete.'));
    } finally {
      setSaving(false);
    }
  };
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);

  // Latest onClose without re-subscribing the key handler on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const close = useCallback(() => { setOpen(false); setTimeout(() => onCloseRef.current(), ANIM_MS); }, []);

  // Slide in on mount; slide out before unmounting.
  useEffect(() => {
    const t = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(t);
  }, []);

  // Fetch on customer change; ignore a stale response if the id changed first.
  useEffect(() => {
    let active = true;
    setDetail(null);
    setContact(null);
    setSaveErr(null);
    setError(false);
    getCustomerDetail(customerId)
      .then(d => { if (active) setDetail(d); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [customerId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const name = detail ? customerLabel(detail.name) : '';
  const chMax = Math.max(...(detail?.channels.map(c => c.revenue) ?? [1]), 1);

  return (
    <div className="fixed inset-0 z-50">
      {/* backdrop */}
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={close}
      />
      {/* panel */}
      <aside
        role="dialog"
        aria-label="Customer detail"
        className={`absolute right-0 top-0 h-full w-full max-w-[440px] bg-[var(--bg-surface)] border-l border-[var(--border)] shadow-[0_8px_24px_rgba(0,0,0,.6)] flex flex-col transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${open ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {/* header */}
        <div className="flex items-start gap-3 px-5 py-4 border-b border-[var(--border)]">
          <span className="w-11 h-11 rounded-full bg-[var(--bg-overlay)] border border-[var(--border)] flex items-center justify-center font-mono text-[14px] font-medium text-[var(--text-primary)] flex-shrink-0">
            {detail ? initials(name) : '·'}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)] truncate">{detail ? name : 'Loading…'}</h2>
              <SegmentBadge segment={detail?.segment} />
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 font-mono">
              {detail?.code ?? (detail?.source === 'mf' ? 'Added in back-office' : '—')}{detail?.joinDate ? ` · since ${new Date(detail.joinDate).getFullYear()}` : ''}
            </p>
          </div>
          <button
            onClick={close}
            aria-label="Close"
            className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] flex-shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error && <p className="px-5 py-6 text-[12px] text-[var(--danger)]">Could not load this customer.</p>}
          {!error && !detail && <p className="px-5 py-6 text-[12px] text-[var(--text-faint)]">Loading…</p>}

          {detail && (
            <div className="divide-y divide-[var(--border)]">
              {/* contact */}
              <div className="px-5 py-4 space-y-1.5">
                {[
                  ['Email', detail.email],
                  ['Phone', detail.mobile],
                  ['First order', fmtDate(detail.firstOrderAt)],
                  ['Last order', fmtDate(detail.lastOrderAt)],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="text-[var(--text-muted)]">{k}</span>
                    <span className={`text-right truncate ${k === 'Email' || k === 'Phone' ? 'font-mono text-[11px]' : ''} text-[var(--text-primary)]`}>{v || '—'}</span>
                  </div>
                ))}
                {contact ? (
                  <form className="pt-2 space-y-2" onSubmit={e => { e.preventDefault(); saveForm(contact); }}>
                    <input aria-label="Name" placeholder="Name" className={`${inputCls} disabled:opacity-50`} disabled={detail.source !== 'mf'}
                      title={detail.source !== 'mf' ? 'A DealPOS customer keeps their name: it links their order history.' : undefined}
                      value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} />
                    <input aria-label="Email" type="email" placeholder="Email" className={inputCls}
                      value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })} />
                    <input aria-label="Phone" type="tel" placeholder="Phone" className={inputCls}
                      value={contact.phone} onChange={e => setContact({ ...contact, phone: e.target.value })} />
                    {detail.source === 'mf' && (
                      <select aria-label="Channel" className={inputCls} value={contact.channel} onChange={e => setContact({ ...contact, channel: e.target.value })}>
                        <option value="">No channel</option>
                        {[...new Set([contact.channel, ...ENTRY_CHANNELS])].filter(Boolean).map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    )}
                    <textarea aria-label="Notes" placeholder="Notes" rows={2} className={`${inputCls} resize-none`}
                      value={contact.notes} onChange={e => setContact({ ...contact, notes: e.target.value })} />
                    {detail.source === 'mf' && contact.name.trim() !== detail.name && (
                      <p className="text-[11px] text-[var(--text-muted)]">Renaming also moves their MF orders and register sales to the new name.</p>
                    )}
                    <div className="flex items-center gap-3 text-[12px]">
                      <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-[6px] bg-[var(--accent)] text-[var(--accent-text)] font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
                      <button type="button" onClick={() => { setContact(null); setSaveErr(null); }} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">Cancel</button>
                      {detail.source === 'mf' && isManager(user) && (
                        <button type="button" onClick={remove} disabled={saving} className="ml-auto text-[var(--danger)] hover:underline disabled:opacity-50">Delete customer</button>
                      )}
                    </div>
                  </form>
                ) : (
                  <button type="button" className="text-[12px] text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                    onClick={() => setContact({
                      name: detail.name, email: detail.email ?? '', phone: detail.mobile ?? '', channel: detail.channel ?? '', notes: detail.notes ?? '',
                    })}>Edit details</button>
                )}
                {saveErr && <p role="alert" className="text-[11px] text-[var(--danger)]">{saveErr}</p>}
              </div>

              {/* customer type (MF data; DealPOS has no wholesale flag) */}
              <div className="px-5 py-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] text-[var(--text-primary)]">Customer type</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">Wholesale buyers get their own segment.</p>
                </div>
                <div className={saving ? 'opacity-50 pointer-events-none' : ''}>
                  <Segmented
                    value={detail.wholesale ? 'wholesale' : 'retail'}
                    onChange={v => setWholesale(v === 'wholesale')}
                    options={[{ value: 'retail', label: 'Retail' }, { value: 'wholesale', label: 'Wholesale' }]}
                  />
                </div>
              </div>
              {detail.notes && (
                <div className="px-5 py-3 text-[12px] text-[var(--text-secondary)] whitespace-pre-line">{detail.notes}</div>
              )}

              {/* headline figures */}
              <div className="px-5 py-4 flex gap-2">
                <Stat label="Lifetime" value={fmtIdrCompact(detail.lifetime)} title={fmtIdr(detail.lifetime)} />
                <Stat label="Orders" value={String(detail.orders)} />
                <Stat label="Avg order" value={fmtIdrCompact(detail.avgOrder)} title={fmtIdr(detail.avgOrder)} />
              </div>

              {/* channel mix */}
              {detail.channels.length > 0 && (
                <div className="px-5 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-3">Channel mix</p>
                  <div className="space-y-2.5">
                    {detail.channels.map(c => (
                      <div key={c.tag}>
                        <div className="flex items-center justify-between mb-1 gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-primary)] min-w-0">
                            <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: channelColor(c.tag) }} />
                            <span className="truncate">{channelLabel(c.tag) || 'Untagged'}</span>
                            <span className="text-[10px] text-[var(--text-muted)] flex-shrink-0">· {c.orders}</span>
                          </span>
                          <span className="font-mono text-[12px] text-[var(--text-primary)] flex-shrink-0">{fmtIdrCompact(c.revenue)}</span>
                        </div>
                        <span className="block h-[5px] rounded-full bg-[var(--neutral-t)] overflow-hidden">
                          <span className="block h-full rounded-full" style={{ width: `${(c.revenue / chMax) * 100}%`, background: channelColor(c.tag) }} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* recent orders */}
              <div className="px-5 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-2">Recent orders</p>
                {detail.recentOrders.length === 0 && <p className="text-[11px] text-[var(--text-faint)]">No orders on record.</p>}
                <div className="flex flex-col -mx-2">
                  {detail.recentOrders.map(o => (
                    <Link
                      key={o.id}
                      to={`/orders/${o.id}`}
                      className="flex items-center gap-3 px-2 py-2 rounded-[6px] hover:bg-[var(--bg-overlay)] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] text-[var(--text-primary)] truncate">{o.number}</span>
                          <OrderStatusPill status={o.status} />
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {fmtDate(o.date)} · {o.lines} item{o.lines === 1 ? '' : 's'}{o.tag ? ` · ${channelLabel(o.tag)}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-[12px] text-[var(--text-primary)] flex-shrink-0">{fmtIdrCompact(o.amount)}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
