// Visitor + finance analytics for the back office.
// All day buckets are Asia/Jakarta (UTC+7); timestamps are stored in UTC.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

const TZ_MS = 7 * 3600e3;
const DAY_MS = 864e5;

export const RANGES = {
  "7d": { days: 7, label: "7 days" },
  "30d": { days: 30, label: "30 days" },
  "90d": { days: 90, label: "90 days" },
} as const;
export type RangeKey = keyof typeof RANGES;

export function parseRange(v: string | string[] | undefined): RangeKey {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s in RANGES ? (s as RangeKey) : "30d";
}

export type Period = { start: Date; end: Date; prevStart: Date; days: number };

export function jakartaDayStart(d = new Date()): Date {
  return new Date(Math.floor((d.getTime() + TZ_MS) / DAY_MS) * DAY_MS - TZ_MS);
}

export function periodFor(days: number, now = new Date()): Period {
  const start = new Date(jakartaDayStart(now).getTime() - (days - 1) * DAY_MS);
  return { start, end: now, prevStart: new Date(start.getTime() - days * DAY_MS), days };
}

/** "YYYY-MM-DD" keys (Jakarta) for every day in the period, oldest first. */
export function dayKeys(p: Period): string[] {
  return Array.from({ length: p.days }, (_, i) =>
    new Date(p.start.getTime() + TZ_MS + i * DAY_MS).toISOString().slice(0, 10),
  );
}

export const PAID_STATUSES = ["PAID", "PACKED", "SHIPPED", "COMPLETED"] as const;
const PAID_SQL = Prisma.sql`('PAID','PACKED','SHIPPED','COMPLETED')`;

const num = (v: unknown): number => (v == null ? 0 : Number(v));

export function delta(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0;
  return (cur - prev) / prev;
}

// ───────────────────────── Visitors ─────────────────────────

export type SeriesPoint = { day: string; value: number };

type VisitorTotals = { visitors: number; sessions: number; views: number; bounces: number };

async function visitorTotals(from: Date, to: Date): Promise<VisitorTotals> {
  const [row] = await prisma.$queryRaw<
    { visitors: bigint; sessions: bigint; views: bigint; bounces: bigint }[]
  >`
    WITH s AS (
      SELECT "sessionId", COUNT(*) AS n FROM "PageView"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY "sessionId"
    )
    SELECT
      (SELECT COUNT(DISTINCT "visitorId") FROM "PageView" WHERE "createdAt" >= ${from} AND "createdAt" < ${to}) AS visitors,
      (SELECT COUNT(*) FROM s) AS sessions,
      (SELECT COALESCE(SUM(n), 0) FROM s) AS views,
      (SELECT COUNT(*) FROM s WHERE n = 1) AS bounces`;
  return {
    visitors: num(row?.visitors),
    sessions: num(row?.sessions),
    views: num(row?.views),
    bounces: num(row?.bounces),
  };
}

async function ranked(
  column: "path" | "referrer" | "device" | "country",
  p: Period,
  limit: number,
): Promise<{ key: string | null; visitors: number; views: number }[]> {
  const col = Prisma.raw(`"${column}"`);
  const rows = await prisma.$queryRaw<{ key: string | null; visitors: bigint; views: bigint }[]>`
    SELECT ${col} AS key, COUNT(DISTINCT "visitorId") AS visitors, COUNT(*) AS views
    FROM "PageView"
    WHERE "createdAt" >= ${p.start} AND "createdAt" < ${p.end}
    GROUP BY ${col}
    ORDER BY visitors DESC, views DESC
    LIMIT ${limit}`;
  return rows.map((r) => ({ key: r.key, visitors: num(r.visitors), views: num(r.views) }));
}

export async function visitorReport(p: Period) {
  const prevEnd = p.start;
  const [cur, prev, daily, pages, referrers, devices, countries, funnelRow, webOrders, prevWebOrders] =
    await Promise.all([
      visitorTotals(p.start, p.end),
      visitorTotals(p.prevStart, prevEnd),
      prisma.$queryRaw<{ day: string; visitors: bigint; views: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt" + interval '7 hours'), 'YYYY-MM-DD') AS day,
               COUNT(DISTINCT "visitorId") AS visitors, COUNT(*) AS views
        FROM "PageView"
        WHERE "createdAt" >= ${p.start} AND "createdAt" < ${p.end}
        GROUP BY 1 ORDER BY 1`,
      ranked("path", p, 8),
      ranked("referrer", p, 6),
      ranked("device", p, 3),
      ranked("country", p, 6),
      prisma.$queryRaw<{ product: bigint; cart: bigint; checkout: bigint }[]>`
        SELECT
          COUNT(DISTINCT "sessionId") FILTER (WHERE "path" LIKE '/releases/%') AS product,
          COUNT(DISTINCT "sessionId") FILTER (WHERE "path" = '/cart') AS cart,
          COUNT(DISTINCT "sessionId") FILTER (WHERE "path" LIKE '/checkout%') AS checkout
        FROM "PageView"
        WHERE "createdAt" >= ${p.start} AND "createdAt" < ${p.end}`,
      prisma.order.count({
        where: {
          channel: { type: "WEBSITE" },
          status: { in: [...PAID_STATUSES] },
          createdAt: { gte: p.start, lt: p.end },
        },
      }),
      prisma.order.count({
        where: {
          channel: { type: "WEBSITE" },
          status: { in: [...PAID_STATUSES] },
          createdAt: { gte: p.prevStart, lt: prevEnd },
        },
      }),
    ]);

  const byDay = new Map(daily.map((d) => [d.day, d]));
  const keys = dayKeys(p);
  const f = funnelRow[0];
  const rate = (a: number, b: number) => (b ? a / b : 0);

  return {
    totals: cur,
    prev,
    conversion: rate(webOrders, cur.sessions),
    prevConversion: rate(prevWebOrders, prev.sessions),
    bounceRate: rate(cur.bounces, cur.sessions),
    prevBounceRate: rate(prev.bounces, prev.sessions),
    viewsPerSession: rate(cur.views, cur.sessions),
    visitorsSeries: keys.map((day) => ({ day, value: num(byDay.get(day)?.visitors) })),
    viewsSeries: keys.map((day) => ({ day, value: num(byDay.get(day)?.views) })),
    pages,
    referrers: referrers.map((r) => ({ ...r, key: r.key ?? "Direct / none" })),
    devices,
    countries: countries.map((r) => ({ ...r, key: r.key ?? "Unknown" })),
    funnel: [
      { label: "Sessions", value: cur.sessions },
      { label: "Viewed a release", value: num(f?.product) },
      { label: "Opened cart", value: num(f?.cart) },
      { label: "Reached checkout", value: num(f?.checkout) },
      { label: "Paid web orders", value: webOrders },
    ],
  };
}

// ───────────────────────── Finance ─────────────────────────

type MoneyTotals = {
  orders: number;
  gross: number;
  discount: number;
  tax: number;
  shipping: number;
  fees: number;
  collected: number;
};

async function moneyTotals(from: Date, to: Date): Promise<MoneyTotals> {
  const agg = await prisma.order.aggregate({
    _count: { _all: true },
    _sum: {
      subtotal: true,
      discount: true,
      tax: true,
      shippingFee: true,
      channelFeeAmount: true,
      paymentFeeAmount: true,
      total: true,
    },
    where: { status: { in: [...PAID_STATUSES] }, createdAt: { gte: from, lt: to } },
  });
  const s = agg._sum;
  return {
    orders: agg._count._all,
    gross: num(s.subtotal),
    discount: num(s.discount),
    tax: num(s.tax),
    shipping: num(s.shippingFee),
    fees: num(s.channelFeeAmount) + num(s.paymentFeeAmount),
    collected: num(s.total),
  };
}

/** Cost of goods sold, estimated from each variant's weighted-average purchase-order cost. */
async function cogs(from: Date, to: Date): Promise<{ cost: number; costedRevenue: number; revenue: number }> {
  const [row] = await prisma.$queryRaw<{ cost: unknown; costed_revenue: unknown; revenue: unknown }[]>`
    WITH unit_cost AS (
      SELECT "variantId",
             SUM("unitCostIdr" * GREATEST("qtyReceived", 0))::numeric / NULLIF(SUM(GREATEST("qtyReceived", 0)), 0) AS cost
      FROM "PurchaseOrderLine"
      WHERE "variantId" IS NOT NULL AND "unitCostIdr" > 0
      GROUP BY "variantId"
    )
    SELECT
      COALESCE(SUM(oi.qty * uc.cost), 0) AS cost,
      COALESCE(SUM(oi.qty * oi."unitPriceIdr") FILTER (WHERE uc.cost IS NOT NULL), 0) AS costed_revenue,
      COALESCE(SUM(oi.qty * oi."unitPriceIdr"), 0) AS revenue
    FROM "OrderItem" oi
    JOIN "Order" o ON o.id = oi."orderId"
    LEFT JOIN unit_cost uc ON uc."variantId" = oi."variantId"
    WHERE o.status IN ${PAID_SQL} AND o."createdAt" >= ${from} AND o."createdAt" < ${to}`;
  return { cost: num(row?.cost), costedRevenue: num(row?.costed_revenue), revenue: num(row?.revenue) };
}

export async function financeReport(p: Period) {
  const prevEnd = p.start;
  const [cur, prev, curCogs, prevCogs, daily, channels, methods, products, refunds, pending, purchases] =
    await Promise.all([
      moneyTotals(p.start, p.end),
      moneyTotals(p.prevStart, prevEnd),
      cogs(p.start, p.end),
      cogs(p.prevStart, prevEnd),
      prisma.$queryRaw<{ day: string; net: unknown; orders: bigint }[]>`
        SELECT to_char(date_trunc('day', "createdAt" + interval '7 hours'), 'YYYY-MM-DD') AS day,
               SUM(subtotal - discount) AS net, COUNT(*) AS orders
        FROM "Order"
        WHERE status IN ${PAID_SQL} AND "createdAt" >= ${p.start} AND "createdAt" < ${p.end}
        GROUP BY 1 ORDER BY 1`,
      prisma.$queryRaw<{ name: string; type: string; orders: bigint; net: unknown; fees: unknown }[]>`
        SELECT c.name, c.type::text AS type, COUNT(o.id) AS orders,
               SUM(o.subtotal - o.discount) AS net,
               SUM(o."channelFeeAmount" + o."paymentFeeAmount") AS fees
        FROM "Order" o JOIN "Channel" c ON c.id = o."channelId"
        WHERE o.status IN ${PAID_SQL} AND o."createdAt" >= ${p.start} AND o."createdAt" < ${p.end}
        GROUP BY c.id ORDER BY net DESC`,
      prisma.$queryRaw<{ method: string | null; count: bigint; amount: unknown }[]>`
        SELECT COALESCE(method, gateway) AS method, COUNT(*) AS count, SUM(amount) AS amount
        FROM "Payment"
        WHERE status = 'PAID' AND COALESCE("paidAt", "createdAt") >= ${p.start} AND COALESCE("paidAt", "createdAt") < ${p.end}
        GROUP BY 1 ORDER BY amount DESC LIMIT 8`,
      prisma.$queryRaw<{ name: string; qty: bigint; revenue: unknown }[]>`
        SELECT oi."nameSnapshot" AS name, SUM(oi.qty) AS qty, SUM(oi.qty * oi."unitPriceIdr") AS revenue
        FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
        WHERE o.status IN ${PAID_SQL} AND o."createdAt" >= ${p.start} AND o."createdAt" < ${p.end}
        GROUP BY oi."variantId", oi."nameSnapshot" ORDER BY revenue DESC LIMIT 8`,
      prisma.order.aggregate({
        _count: { _all: true },
        _sum: { total: true },
        where: { status: "REFUNDED", updatedAt: { gte: p.start, lt: p.end } },
      }),
      prisma.order.aggregate({
        _count: { _all: true },
        _sum: { total: true },
        where: { status: "PENDING_PAYMENT" },
      }),
      prisma.purchaseOrder.aggregate({
        _count: { _all: true },
        _sum: { subtotalIdr: true },
        where: { status: { in: ["RECEIVED", "PARTIAL"] }, receivedAt: { gte: p.start, lt: p.end } },
      }),
    ]);

  const net = cur.gross - cur.discount;
  const prevNet = prev.gross - prev.discount;
  const profit = net - curCogs.cost - cur.fees;
  const prevProfit = prevNet - prevCogs.cost - prev.fees;
  const byDay = new Map(daily.map((d) => [d.day, d]));

  return {
    cur,
    prev,
    net,
    prevNet,
    cogs: curCogs.cost,
    cogsCoverage: curCogs.revenue ? curCogs.costedRevenue / curCogs.revenue : 0,
    profit,
    prevProfit,
    margin: net ? profit / net : 0,
    prevMargin: prevNet ? prevProfit / prevNet : 0,
    aov: cur.orders ? net / cur.orders : 0,
    prevAov: prev.orders ? prevNet / prev.orders : 0,
    netSeries: dayKeys(p).map((day) => ({ day, value: num(byDay.get(day)?.net) })),
    channels: channels.map((c) => ({
      name: c.name,
      type: c.type,
      orders: num(c.orders),
      net: num(c.net),
      fees: num(c.fees),
    })),
    methods: methods.map((m) => ({ key: m.method ?? "Other", count: num(m.count), amount: num(m.amount) })),
    products: products.map((r) => ({ name: r.name, qty: num(r.qty), revenue: num(r.revenue) })),
    refunds: { count: refunds._count._all, amount: num(refunds._sum.total) },
    pending: { count: pending._count._all, amount: num(pending._sum.total) },
    purchases: { count: purchases._count._all, amount: num(purchases._sum.subtotalIdr) },
  };
}
