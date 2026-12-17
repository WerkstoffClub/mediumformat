import type { Location, PosPayment, PosSale, PosSaleLine } from '@prisma/client';

type Sale = PosSale & { lines: PosSaleLine[]; payments: PosPayment[]; location: Location | null };
type ReleaseRef = { id: string; artist: string; title: string; imageUrl: string | null; format: string };

const methodLabel = (p: PosPayment) => {
  if (p.method === 'CASH') return 'Cash';
  if (p.method === 'EDC') return `EDC ${p.edcBank ?? ''}`.trim();
  if (p.method === 'XENDIT') return `Xendit ${p.xenditPaidMethod ?? p.xenditChannel ?? ''}`.trim();
  return p.otherMethodName ?? 'Other';
};

/** A register sale in the shape the order page shows (see OpsService.order). */
export function shapePosOrder(s: Sale, releases: ReleaseRef[]) {
  const paid = s.status === 'PAID';
  const date = s.paidAt ?? s.createdAt;
  return {
    id: s.id,
    number: s.number,
    source: 'pos' as const,
    outlet: s.location?.name ?? null,
    customerName: s.customerName,
    email: s.customerEmail,
    phone: s.customerPhone,
    tag: null,
    channel: 'POS',
    /** Raw register status and whether money went through Xendit (void/edit rules). */
    posStatus: s.status,
    paidOnline: s.payments.some(p => p.method === 'XENDIT'),
    status: paid ? 'completed' : s.status === 'PENDING' ? 'pending' : 'cancelled',
    date,
    created: s.createdAt,
    amount: s.totalIdr,
    gross: s.subtotalIdr,
    discountTotal: s.discountIdr,
    tax: s.taxIdr,
    sales: s.totalIdr,
    surcharge: null,
    paymentStatus: paid ? 'Paid' : s.status === 'PENDING' ? 'Unpaid' : null,
    fulfillment: null,
    notes: null,
    isVoid: !paid && s.status !== 'PENDING',
    lines: s.lines.map(l => ({
      id: l.id,
      name: `${l.artist} — ${l.title}`,
      code: null,
      variantId: null,
      quantity: l.qty,
      cost: l.unitCostIdr,
      price: l.unitPriceIdr,
      discountAmount: null,
      sales: l.unitPriceIdr * l.qty,
      release: releases.find(r => r.id === l.releaseId) ?? null,
    })),
    payments: s.payments.filter(p => p.status === 'PAID').map(p => ({
      id: p.id,
      date: p.paidAt ?? date,
      amount: p.amountIdr,
      method: methodLabel(p),
      note: null,
    })),
    tracking: null,
  };
}
