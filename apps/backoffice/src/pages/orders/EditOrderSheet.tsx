import { useMemo, useState } from 'react';
import type { OrderDetail } from '../../api/ops';
import { updateWebOrder, type WebOrderEdit } from '../../api/webOrders';
import { updatePosSale, type PosSaleEdit } from '../../api/posSales';
import { Drawer, Field, Section, Segmented, btnGhost, btnPrimary, errMsg, inputCls } from '../../components/ui/Drawer';
import { ENTRY_CHANNELS } from '../../components/ui/OrderStatus';
import { fmtRp } from '../../lib/idFormat';
import { fromWibInput, toWibInput } from '../../lib/wib';

const digits = (v: string) => v.replace(/[^0-9]/g, '');

/**
 * Admin: correct a recorded order — an MF order (website / back-office) or a
 * register sale. Contact, date, unit prices and discount; MF orders also their
 * channel, delivery details, fee and notes. Quantities stay as they were: they
 * already moved stock. DealPOS invoices are a read-only mirror and never edited.
 */
export function EditOrderSheet({ order, onClose, onSaved }: {
  order: OrderDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const mf = order.source === 'mf';
  /** Amounts are fixed while a Xendit invoice is open (MF) or after a Xendit payment (register). */
  const moneyLocked = mf ? Boolean(order.xenditOpen) : Boolean(order.paidOnline);

  const initial = useMemo(() => ({
    customerName: order.customerName ?? '',
    email: order.email ?? '',
    phone: order.phone ?? '',
    channel: order.channel ?? '',
    fulfilment: order.fulfilment ?? 'PICKUP',
    address: order.addressLine ?? '',
    city: order.city ?? '',
    postalCode: order.postalCode ?? '',
    notes: order.notes ?? '',
    date: toWibInput(order.date),
    discount: String(Math.round(Number(order.discountTotal ?? 0))),
    shipping: String(order.shippingIdr ?? 0),
    prices: Object.fromEntries(order.lines.map(l => [l.id, String(Math.round(Number(l.price)))])) as Record<string, string>,
  }), [order]);

  const [f, setF] = useState(initial);
  const set = <K extends keyof typeof initial>(k: K, v: (typeof initial)[K]) => setF(prev => ({ ...prev, [k]: v }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtotal = order.lines.reduce((s, l) => s + Number(f.prices[l.id] || 0) * Number(l.quantity), 0);
  const discount = Math.min(subtotal, Number(f.discount || 0));
  const shipping = mf ? Number(f.shipping || 0) : 0;
  const total = subtotal - discount + shipping;

  const pricesChanged = order.lines.filter(l => f.prices[l.id] !== initial.prices[l.id]);
  const changed = <K extends keyof typeof initial>(k: K) => f[k] !== initial[k];
  const dirty = (Object.keys(initial) as Array<keyof typeof initial>).some(k => k !== 'prices' && changed(k)) || pricesChanged.length > 0;

  async function save(close: () => void) {
    setError(null);
    if (mf && f.customerName.trim().length < 2) return setError('Customer name needs at least 2 characters.');
    const placedAt = changed('date') ? fromWibInput(f.date) : null;
    if (changed('date') && !placedAt) return setError('Enter a valid date and time.');
    const lines = pricesChanged.map(l => ({ id: l.id, unitPriceIdr: Number(f.prices[l.id] || 0) }));
    setSaving(true);
    try {
      if (mf) {
        const body: WebOrderEdit = {};
        if (changed('customerName')) body.customerName = f.customerName.trim();
        if (changed('email')) body.email = f.email.trim();
        if (changed('phone')) body.phone = f.phone.trim();
        if (changed('channel')) body.channel = f.channel.trim();
        if (changed('fulfilment')) body.fulfilment = f.fulfilment;
        if (changed('address')) body.address = f.address;
        if (changed('city')) body.city = f.city;
        if (changed('postalCode')) body.postalCode = f.postalCode;
        if (changed('notes')) body.notes = f.notes;
        if (placedAt) body.placedAt = placedAt;
        if (lines.length) body.lines = lines;
        if (changed('discount')) body.discountIdr = Number(f.discount || 0);
        if (changed('shipping')) body.shippingIdr = Number(f.shipping || 0);
        await updateWebOrder(order.id, body);
      } else {
        const body: PosSaleEdit = {};
        if (changed('customerName') || changed('email') || changed('phone')) {
          body.customer = { name: f.customerName.trim(), email: f.email.trim(), phone: f.phone.trim() };
        }
        if (placedAt) body.soldAt = placedAt;
        if (lines.length) body.lines = lines;
        if (changed('discount')) body.discountIdr = Number(f.discount || 0);
        await updatePosSale(order.id, body);
      }
      onSaved();
      close();
    } catch (e) {
      setError(errMsg(e, 'Could not save the changes.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      eyebrow={mf ? 'Edit order · admin' : 'Edit register sale · admin'}
      title={order.number}
      onClose={onClose}
      footer={close => (
        <>
          {error && <p role="alert" className="text-[11px] text-[var(--danger)] flex-1 min-w-0">{error}</p>}
          {!error && <p className="text-[11px] text-[var(--text-muted)] flex-1">Total {fmtRp(total)}</p>}
          <button type="button" className={btnGhost} onClick={close}>Cancel</button>
          <button type="button" className={btnPrimary} disabled={!dirty || saving} onClick={() => save(close)}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </>
      )}
    >
      <Section title="Customer">
        <Field label={mf ? 'Name' : 'Name (blank = walk-in)'}>
          <input className={inputCls} value={f.customerName} onChange={e => set('customerName', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email"><input type="email" className={inputCls} value={f.email} onChange={e => set('email', e.target.value)} /></Field>
          <Field label="Phone"><input type="tel" className={inputCls} value={f.phone} onChange={e => set('phone', e.target.value)} /></Field>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">Orders are linked to customers by name: renaming moves this order to that customer.</p>
      </Section>

      <Section title="Date">
        <Field label={mf ? 'Placed (WIB)' : 'Sold (WIB)'}>
          <input type="datetime-local" className={inputCls} value={f.date} max={toWibInput(new Date())} onChange={e => set('date', e.target.value)} />
        </Field>
        <p className="text-[11px] text-[var(--text-muted)]">Back-date an order rung up late; reports count it on this day.</p>
      </Section>

      {mf && (
        <Section title="Channel & delivery">
          <Field label="Channel">
            <select className={inputCls} value={f.channel} onChange={e => set('channel', e.target.value)}>
              {[...new Set([f.channel, ...ENTRY_CHANNELS])].filter(Boolean).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Segmented
            value={f.fulfilment}
            onChange={v => set('fulfilment', v)}
            options={[{ value: 'PICKUP', label: 'Pick up in store' }, { value: 'DELIVERY', label: 'Delivery' }]}
          />
          {f.fulfilment === 'DELIVERY' && (
            <>
              <Field label="Address"><textarea rows={2} className={`${inputCls} resize-none`} value={f.address} onChange={e => set('address', e.target.value)} /></Field>
              <div className="grid grid-cols-[1fr_120px] gap-3">
                <Field label="City"><input className={inputCls} value={f.city} onChange={e => set('city', e.target.value)} /></Field>
                <Field label="Postal code"><input className={`${inputCls} font-mono`} value={f.postalCode} onChange={e => set('postalCode', digits(e.target.value).slice(0, 5))} /></Field>
              </div>
            </>
          )}
          <Field label="Notes"><textarea rows={2} className={`${inputCls} resize-none`} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
        </Section>
      )}

      <Section title="Prices">
        {moneyLocked && (
          <p className="text-[11px] text-[var(--warning)]">
            {mf
              ? 'A Xendit invoice is open for this total — amounts can change once it is paid or cancelled.'
              : 'Paid through Xendit — the amounts are fixed there. Void the sale and ring it up again to change them.'}
          </p>
        )}
        <div className={moneyLocked ? 'opacity-50 pointer-events-none space-y-2' : 'space-y-2'}>
          {order.lines.map(l => (
            <div key={l.id} className="grid grid-cols-[1fr_auto_120px] gap-2 items-center text-[12px]">
              <span className="truncate text-[var(--text-primary)]" title={l.name}>{l.name}</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">× {Number(l.quantity)}</span>
              <input
                aria-label={`Unit price for ${l.name}`}
                inputMode="numeric"
                className={`${inputCls} text-right font-mono ${f.prices[l.id] !== initial.prices[l.id] ? 'border-[var(--warning)]' : ''}`}
                value={f.prices[l.id]}
                onChange={e => set('prices', { ...f.prices, [l.id]: digits(e.target.value) })}
              />
            </div>
          ))}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <Field label={order.voucherCode ? `Discount (voucher ${order.voucherCode})` : 'Discount (Rp)'}>
              <input inputMode="numeric" className={`${inputCls} text-right font-mono`} value={f.discount} onChange={e => set('discount', digits(e.target.value))} />
            </Field>
            {mf && (
              <Field label={order.shippingLabel ? `Delivery fee · ${order.shippingLabel}` : 'Delivery fee (Rp)'}>
                <input inputMode="numeric" className={`${inputCls} text-right font-mono`} value={f.shipping} onChange={e => set('shipping', digits(e.target.value))} />
              </Field>
            )}
          </div>
        </div>
        <div className="pt-2 mt-1 border-t border-[var(--border-sub)] space-y-1 text-[12px]">
          <div className="flex justify-between text-[var(--text-secondary)]"><span>Subtotal</span><span className="font-mono">{fmtRp(subtotal)}</span></div>
          {discount > 0 && <div className="flex justify-between text-[var(--text-muted)]"><span>Discount</span><span className="font-mono">−{fmtRp(discount)}</span></div>}
          {shipping > 0 && <div className="flex justify-between text-[var(--text-muted)]"><span>Delivery</span><span className="font-mono">{fmtRp(shipping)}</span></div>}
          <div className="flex justify-between font-semibold text-[var(--text-primary)]"><span>Total</span><span className="font-mono">{fmtRp(total)}</span></div>
          {total !== Number(order.amount) && (
            <p className="text-[11px] text-[var(--warning)]">Was {fmtRp(Number(order.amount))}. {mf ? '' : 'The payment is updated to the new total.'}</p>
          )}
        </div>
      </Section>
    </Drawer>
  );
}
