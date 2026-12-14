import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  checkVoucher, checkoutErrorMessage, getCheckoutOptions, getShippingQuotes, placeOrder, quoteErrorMessage,
  type CheckoutOptions, type PlaceOrderInput, type ShippingOption,
} from '../api/storefront';
import { useCart } from '../hooks/useCart';
import { useCurrency } from '../hooks/useCurrency';
import { CartThumb } from '../components/CartThumb';

type Fulfilment = PlaceOrderInput['fulfilment'];
export const LAST_ORDER_KEY = 'mf-last-order';

const VOUCHER_REASON: Record<string, string> = {
  not_found: 'That code does not exist.',
  inactive: 'That code is no longer active.',
  not_started: 'That code is not active yet.',
  expired: 'That code has expired.',
  limit_reached: 'That code has been fully used.',
  below_minimum: 'Your subtotal is below this code’s minimum.',
};

export default function Checkout() {
  const { lines, subtotalIdr, clear } = useCart();
  const { formatPrice } = useCurrency();
  const navigate = useNavigate();
  const [fulfilment, setFulfilment] = useState<Fulfilment>('DELIVERY');
  const [voucher, setVoucher] = useState('');
  const [discount, setDiscount] = useState<{ code: string; idr: number } | null>(null);
  const [voucherMsg, setVoucherMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<CheckoutOptions | null>(null);
  const [postal, setPostal] = useState('');
  const [quotes, setQuotes] = useState<{ state: 'idle' | 'loading' | 'ready' | 'error'; options: ShippingOption[]; message?: string }>({ state: 'idle', options: [] });
  const [shippingCode, setShippingCode] = useState<string | null>(null);
  const [requote, setRequote] = useState(0);

  useEffect(() => { void getCheckoutOptions().then(setOptions); }, []);
  // Delivery is priced here when the shop has couriers set up; otherwise staff confirm it, as before.
  const priced = options?.shippingQuotes === true && fulfilment === 'DELIVERY';
  const online = options?.onlinePayment === true && (fulfilment === 'PICKUP' || options.shippingQuotes);
  const linesKey = lines.map(l => `${l.releaseId}x${l.qty}`).join(',');

  useEffect(() => {
    setShippingCode(null);
    if (!priced || !/^\d{5}$/.test(postal)) { setQuotes({ state: 'idle', options: [] }); return; }
    let stale = false;
    setQuotes({ state: 'loading', options: [] });
    getShippingQuotes(postal, lines.map(l => ({ releaseId: l.releaseId, qty: l.qty })))
      .then(opts => {
        if (stale) return;
        setQuotes({ state: 'ready', options: opts });
        setShippingCode(opts[0]?.code ?? null); // cheapest first; the shopper can change it
      })
      .catch(err => { if (!stale) setQuotes({ state: 'error', options: [], message: quoteErrorMessage(err) }); });
    return () => { stale = true; };
  }, [priced, postal, linesKey, requote]); // eslint-disable-line react-hooks/exhaustive-deps

  if (lines.length === 0) return <Navigate to="/cart" replace />;

  const discountIdr = discount && discount.code === voucher.trim().toUpperCase() ? discount.idr : 0;
  const picked = priced ? quotes.options.find(o => o.code === shippingCode) ?? null : null;
  const shippingIdr = picked?.priceIdr ?? 0;
  const totalIdr = subtotalIdr - discountIdr + shippingIdr;

  async function applyVoucher() {
    const code = voucher.trim().toUpperCase();
    if (!code) return;
    setVoucherMsg(null);
    try {
      const r = await checkVoucher(code, subtotalIdr);
      if (r.valid) { setDiscount({ code, idr: r.discountIdr }); setVoucherMsg(`${code} applied.`); }
      else { setDiscount(null); setVoucherMsg(VOUCHER_REASON[r.reason ?? ''] ?? 'That code cannot be used.'); }
    } catch (err) {
      setVoucherMsg(checkoutErrorMessage(err));
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '').trim() || undefined;
    setSubmitting(true);
    setError(null);
    try {
      const order = await placeOrder({
        customerName: get('name') ?? '',
        email: get('email') ?? '',
        phone: get('phone') ?? '',
        fulfilment,
        address: fulfilment === 'DELIVERY' ? get('address') : undefined,
        city: fulfilment === 'DELIVERY' ? get('city') : undefined,
        postalCode: fulfilment === 'DELIVERY' ? postal.trim() || undefined : undefined,
        shippingCode: picked?.code,
        notes: get('notes'),
        voucherCode: discountIdr ? discount?.code : undefined,
        lines: lines.map(l => ({ releaseId: l.releaseId, qty: l.qty })),
      });
      try { sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order)); } catch { /* private mode */ }
      clear();
      if (order.paymentUrl) {
        // Off to Xendit's page; it sends the shopper back to /order/:number. Keep the button locked meanwhile.
        window.location.assign(order.paymentUrl);
        return;
      }
      navigate(`/order/${order.number}`, { replace: true });
    } catch (err) {
      setError(checkoutErrorMessage(err));
      setSubmitting(false);
      if (priced) setRequote(n => n + 1); // the courier list may have changed: show the current one
    }
  }

  return (
    <div className="co-wrap">
      <div className="co-head">
        <h1 className="co-h1">Checkout</h1>
        <Link to="/cart" className="cta-link">← Back to cart</Link>
      </div>
      <form className="co-grid" onSubmit={onSubmit} noValidate={false}>
        <div className="co-form">
          <fieldset className="co-section">
            <legend>Contact</legend>
            <label className="co-field"><span>Full name</span>
              <input className="fld" name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
            <div className="co-two">
              <label className="co-field"><span>Email</span>
                <input className="fld" name="email" type="email" required maxLength={160} autoComplete="email" /></label>
              <label className="co-field"><span>WhatsApp number</span>
                <input className="fld" name="phone" type="tel" required pattern="\+?[0-9 ()\-]{8,20}" placeholder="0812 3456 7890" autoComplete="tel" /></label>
            </div>
          </fieldset>

          <fieldset className="co-section">
            <legend>How do you want it?</legend>
            <div className="co-tiles" role="radiogroup">
              {([['DELIVERY', 'Delivery', options?.shippingQuotes ? 'Courier to your address. Price shown once you enter your postal code.' : 'Courier to your address. Cost confirmed with payment details.'],
                 ['PICKUP', 'Pick up in store', 'Collect at Medium Format, Jakarta, once paid.']] as const).map(([v, name, meta]) => (
                <label key={v} className={fulfilment === v ? 'co-tile on' : 'co-tile'}>
                  <input type="radio" name="fulfilment" value={v} checked={fulfilment === v} onChange={() => setFulfilment(v)} />
                  <span className="co-tile-name">{name}</span>
                  <span className="co-tile-meta">{meta}</span>
                </label>
              ))}
            </div>
            {fulfilment === 'DELIVERY' && (
              <>
                <label className="co-field"><span>Address</span>
                  <textarea className="fld" name="address" required minLength={5} maxLength={400} rows={3} autoComplete="street-address" /></label>
                <div className="co-two">
                  <label className="co-field"><span>City</span>
                    <input className="fld" name="city" required minLength={2} maxLength={80} autoComplete="address-level2" /></label>
                  <label className="co-field"><span>Postal code</span>
                    <input className="fld" name="postalCode" inputMode="numeric" value={postal} autoComplete="postal-code"
                      maxLength={priced ? 5 : 10} required={priced} pattern={priced ? '[0-9]{5}' : undefined}
                      onChange={e => setPostal(priced ? e.target.value.replace(/\D/g, '') : e.target.value)} /></label>
                </div>
                {priced && (
                  <div className="co-ship" aria-live="polite">
                    {quotes.state === 'idle' && <p className="sum-fine">Enter your postal code to see delivery prices.</p>}
                    {quotes.state === 'loading' && <p className="sum-fine" role="status">Getting delivery prices…</p>}
                    {quotes.state === 'error' && (
                      <p className="co-error" role="alert">{quotes.message}{' '}
                        <button type="button" className="cta-link" onClick={() => setRequote(n => n + 1)}>Try again</button></p>
                    )}
                    {quotes.state === 'ready' && quotes.options.length === 0 && (
                      <p className="co-error" role="alert">No courier delivers to that postal code. Check it, or choose pick up in store.</p>
                    )}
                    {quotes.state === 'ready' && quotes.options.length > 0 && (
                      <div className="co-tiles" role="radiogroup" aria-label="Courier">
                        {quotes.options.map(o => (
                          <label key={o.code} className={shippingCode === o.code ? 'co-tile on' : 'co-tile'}>
                            <input type="radio" name="shipping" value={o.code} checked={shippingCode === o.code} onChange={() => setShippingCode(o.code)} />
                            <span className="co-tile-name">{o.label}</span>
                            <span className="co-tile-meta">{[o.etaText, formatPrice(o.priceIdr)].filter(Boolean).join(' · ')}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            <label className="co-field"><span>Notes <em>optional</em></span>
              <textarea className="fld" name="notes" maxLength={600} rows={2} /></label>
          </fieldset>

          <fieldset className="co-section">
            <legend>Payment</legend>
            {online ? (
              <p className="co-pay">You pay on Xendit&rsquo;s secure page right after this: QRIS, bank transfer (virtual account) or e-wallet. Your records are held for {options?.paymentWindowMin} minutes while you pay.</p>
            ) : (
              <p className="co-pay">After you place the order we send payment details (bank transfer or QRIS) to your WhatsApp and email. Your records are held for you while we wait for payment.</p>
            )}
          </fieldset>
        </div>

        <aside className="co-summary">
          <ul className="sum-lines">
            {lines.map(l => (
              <li key={l.releaseId}>
                <CartThumb imageUrl={l.imageUrl} alt={`${l.artist} — ${l.title}`} />
                <div className="sum-line-txt"><strong>{l.artist}</strong><span>{l.title}{l.qty > 1 ? ` × ${l.qty}` : ''}</span></div>
                <span className="mono">{formatPrice(l.priceIdr * l.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="co-voucher">
            <input className="fld" value={voucher} onChange={e => setVoucher(e.target.value)} placeholder="Voucher code" aria-label="Voucher code" maxLength={40} />
            <button type="button" className="btn-secondary" onClick={applyVoucher} disabled={!voucher.trim()}>Apply</button>
          </div>
          {voucherMsg && <p className="sum-fine" role="status">{voucherMsg}</p>}
          <div className="sum-row"><span>Subtotal</span><span className="mono">{formatPrice(subtotalIdr)}</span></div>
          {discountIdr > 0 && <div className="sum-row"><span>Voucher {discount?.code}</span><span className="mono">−{formatPrice(discountIdr)}</span></div>}
          {priced ? (
            <div className="sum-row"><span>Delivery{picked ? ` · ${picked.label}` : ''}</span>
              {picked ? <span className="mono">{formatPrice(picked.priceIdr)}</span> : <span className="sum-fine">Enter postal code</span>}</div>
          ) : (
            <div className="sum-row sum-note"><span>Delivery</span><span>{fulfilment === 'PICKUP' ? 'Free (pickup)' : 'Confirmed with payment details'}</span></div>
          )}
          <div className="sum-row sum-total"><span>Total</span><span className="mono">{formatPrice(totalIdr)}</span></div>
          {error && <p className="co-error" role="alert">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={submitting || (priced && !picked)}>
            {submitting ? (online ? 'Taking you to payment…' : 'Placing order…') : online ? 'Pay now' : 'Place order'}
          </button>
          <p className="sum-fine">{online
            ? 'Prices and stock are checked again when you pay. Nothing is charged until you complete payment.'
            : 'You pay nothing now. Prices and stock are checked again when you place the order.'}</p>
        </aside>
      </form>
    </div>
  );
}
