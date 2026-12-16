import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getOrderStatus, type OrderStatusView, type PlacedOrder } from '../api/storefront';
import { useCurrency } from '../hooks/useCurrency';
import { formatIDR } from '../lib/idr';
import { LAST_ORDER_KEY } from './Checkout';

function readLastOrder(number: string | undefined): PlacedOrder | null {
  try {
    const o = JSON.parse(sessionStorage.getItem(LAST_ORDER_KEY) ?? 'null') as PlacedOrder | null;
    return o && o.number === number ? o : null;
  } catch {
    return null;
  }
}

/** Xendit sends the shopper back before its callback always arrives, so keep asking for a while. */
const POLL_EVERY_MS = 4000;
const POLL_FOR_MS = 90_000;

const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
const clockTime = (iso: string) => clock.format(new Date(iso)).replace('.', ':');

export default function OrderPlaced() {
  const { number } = useParams();
  const remembered = readLastOrder(number);
  const { formatPrice } = useCurrency();
  const [view, setView] = useState<OrderStatusView | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setView(null);
    setChecked(false);
    if (!number) return;
    const ownOrder = readLastOrder(number) !== null;
    let stop = false;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      const v = await getOrderStatus(number as string);
      if (stop) return;
      if (v) setView(v); // a failed check keeps the last known state
      setChecked(true);
      const again = v ? v.paymentState === 'AWAITING' || v.paymentState === 'CHECKING' : ownOrder;
      if (again && Date.now() - startedAt < POLL_FOR_MS) timer = setTimeout(load, POLL_EVERY_MS);
    }
    void load();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [number]);

  const order = view ?? remembered;
  const state = view?.paymentState ?? (remembered?.paymentUrl ? 'AWAITING' : 'MANUAL');
  const first = remembered ? `, ${remembered.customerName.split(' ')[0]}` : '';
  const pickup = order?.fulfilment === 'PICKUP';

  let title = 'Order received';
  let lede = `Thank you${first}. We will send payment details to your WhatsApp and email shortly. Keep this order number for reference.`;
  if (state === 'AWAITING') {
    title = 'Waiting for payment';
    lede = `Thank you${first}. Pay${view?.paymentExpiresAt ? ` before ${clockTime(view.paymentExpiresAt)} WIB` : ' soon'} to keep your records. This page updates by itself once the payment goes through.`;
  } else if (state === 'PAID') {
    title = 'Payment received';
    lede = `Thank you${first}. ${pickup ? 'We will message you when your order is ready to collect.' : 'We will pack your order and message you when it ships.'} Keep this order number for reference.`;
  } else if (state === 'CHECKING') {
    title = 'Checking your payment';
    lede = 'The time to pay has passed and we are checking whether a payment came through. If you already paid, do not pay again. Come back to this page in a few minutes.';
  } else if (state === 'EXPIRED') {
    title = 'Payment window closed';
    lede = 'Nothing was charged and your items went back on the shelf. If they are still there you can order again.';
  } else if (state === 'REVIEW') {
    title = 'We received your payment';
    lede = 'It reached us after the payment window closed, so the items were released. We will message you on WhatsApp to sort it out. Keep this order number.';
  }

  return (
    <div className="co-wrap co-done">
      <h1 className="co-h1">{title}</h1>
      <p className="co-done-num">Order number <strong className="mono">{number}</strong></p>
      <p className="co-done-lede">{lede}</p>
      {state === 'AWAITING' && order?.paymentUrl && (
        <a className="btn-primary" href={order.paymentUrl}>Pay now · {formatIDR(order.totalIdr)}</a>
      )}
      {!checked && !remembered && <p className="sum-fine" role="status">Checking your order…</p>}
      {order && (
        <div className="co-summary co-done-sum">
          <ul className="sum-lines">
            {order.lines.map(l => (
              <li key={l.releaseId}>
                <div className="sum-line-txt"><strong>{l.artist}</strong><span>{l.title}{l.qty > 1 ? ` × ${l.qty}` : ''}</span></div>
                <span className="mono">{formatPrice(l.unitPriceIdr * l.qty)}</span>
              </li>
            ))}
          </ul>
          {order.discountIdr > 0 && <div className="sum-row"><span>Voucher {order.voucherCode}</span><span className="mono">−{formatPrice(order.discountIdr)}</span></div>}
          {order.shippingLabel && (
            <div className="sum-row"><span>Delivery · {order.shippingLabel}</span><span className="mono">{formatPrice(order.shippingIdr)}</span></div>
          )}
          <div className="sum-row sum-total"><span>Total</span><span className="mono">{formatPrice(order.totalIdr)}</span></div>
          {!order.shippingLabel && (
            <div className="sum-row sum-note"><span>{pickup ? 'Pick up in store' : 'Delivery'}</span><span>{pickup ? 'Free' : 'Cost confirmed with payment details'}</span></div>
          )}
        </div>
      )}
      <Link to="/catalog" className="btn-secondary">Back to the shop</Link>
    </div>
  );
}
