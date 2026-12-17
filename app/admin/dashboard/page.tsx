import Link from "next/link";
import { ArrowRight, PackageCheck, AlertTriangle, Clock } from "lucide-react";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatIdr, formatIdrShort } from "@/lib/format";
import { PAID_STATUSES, delta, jakartaDayStart, periodFor } from "@/lib/analytics";
import { statusLabel, statusPill } from "@/lib/order-status";
import { BarChart, Kpi } from "@/components/admin/Charts";

export const dynamic = "force-dynamic";

const count = (n: number) => n.toLocaleString("en-US");

async function uniqueVisitors(from: Date, to: Date): Promise<number> {
  const [r] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(DISTINCT "visitorId") AS n FROM "PageView" WHERE "createdAt" >= ${from} AND "createdAt" < ${to}`;
  return Number(r?.n ?? 0);
}

export default async function DashboardPage() {
  const session = await auth();
  const role = session?.user?.role;
  const showMoney = can(role, "reports.sales");
  const today = jakartaDayStart();
  const yesterday = new Date(today.getTime() - 864e5);
  const week = periodFor(7);
  const paid = { in: [...PAID_STATUSES] };

  const [todayAgg, yAgg, weekRows, visitorsToday, visitorsY, toPack, pending, lowStock, recent] =
    await Promise.all([
      prisma.order.aggregate({ _sum: { subtotal: true, discount: true }, _count: { _all: true }, where: { status: paid, createdAt: { gte: today } } }),
      prisma.order.aggregate({ _sum: { subtotal: true, discount: true }, _count: { _all: true }, where: { status: paid, createdAt: { gte: yesterday, lt: today } } }),
      prisma.$queryRaw<{ day: string; net: unknown }[]>`
        SELECT to_char(date_trunc('day', "createdAt" + interval '7 hours'), 'YYYY-MM-DD') AS day,
               SUM(subtotal - discount) AS net
        FROM "Order"
        WHERE status IN ('PAID','PACKED','SHIPPED','COMPLETED') AND "createdAt" >= ${week.start}
        GROUP BY 1`,
      uniqueVisitors(today, new Date()),
      uniqueVisitors(yesterday, today),
      prisma.order.count({ where: { status: "PAID" } }),
      prisma.order.count({ where: { status: "PENDING_PAYMENT" } }),
      prisma.stock.findMany({
        where: { onHand: { lte: 1 }, variant: { product: { status: "ACTIVE" } } },
        include: { variant: { select: { sku: true, product: { select: { title: true } } } } },
        orderBy: { onHand: "asc" },
        take: 6,
      }),
      prisma.order.findMany({
        include: { channel: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
    ]);

  const net = (a: typeof todayAgg) => Number(a._sum.subtotal ?? 0) - Number(a._sum.discount ?? 0);
  const byDay = new Map(weekRows.map((r) => [r.day, Number(r.net ?? 0)]));
  const series = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(week.start.getTime() + 7 * 3600e3 + i * 864e5).toISOString().slice(0, 10);
    return { day, value: byDay.get(day) ?? 0 };
  });
  const weekTotal = series.reduce((s, d) => s + d.value, 0);
  const name = session?.user?.name?.split(" ")[0];

  return (
    <>
      <div className="greet">
        <div>
          <h1 className="greet-h1">{name ? `Hi, ${name}` : "Dashboard"}</h1>
          <p className="greet-sub">
            {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta" })}
          </p>
        </div>
        <div className="greet-right">
          <Link href="/admin/pos" className="btn-primary">Open POS</Link>
        </div>
      </div>

      <div className="kpis">
        {showMoney && (
          <Kpi label="Sales today" value={formatIdrShort(net(todayAgg))} delta={delta(net(todayAgg), net(yAgg))} hint="vs yesterday" />
        )}
        <Kpi label="Orders today" value={count(todayAgg._count._all)} delta={delta(todayAgg._count._all, yAgg._count._all)} hint="vs yesterday" />
        <Kpi label="Visitors today" value={count(visitorsToday)} delta={delta(visitorsToday, visitorsY)} hint="vs yesterday" />
        <Kpi label="To pack" value={count(toPack)} hint={pending ? `${count(pending)} awaiting payment` : "all caught up"} />
      </div>

      <div className="dash-grid">
        {showMoney && (
          <section className="panel dash-wide">
            <div className="panel-hdr">
              <h2 className="panel-title">Net sales · 7 days</h2>
              <span className="panel-meta">{formatIdr(weekTotal)}</span>
            </div>
            <div className="panel-body">
              <BarChart data={series} format={formatIdrShort} label="Net sales over the last 7 days" />
            </div>
            <Link href="/admin/reports?tab=visitors" className="panel-foot">
              Visitor &amp; finance analytics <ArrowRight aria-hidden="true" />
            </Link>
          </section>
        )}

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Needs attention</h2>
          </div>
          <ul className="todo">
            <li>
              <Link href="/admin/orders" className="todo-row">
                <PackageCheck aria-hidden="true" />
                <span>Paid orders to pack</span>
                <strong>{count(toPack)}</strong>
              </Link>
            </li>
            <li>
              <Link href="/admin/orders" className="todo-row">
                <Clock aria-hidden="true" />
                <span>Awaiting payment</span>
                <strong>{count(pending)}</strong>
              </Link>
            </li>
            <li>
              <Link href="/admin/inventory" className="todo-row">
                <AlertTriangle aria-hidden="true" />
                <span>Low or out of stock</span>
                <strong>{count(lowStock.length)}{lowStock.length === 6 ? "+" : ""}</strong>
              </Link>
            </li>
          </ul>
          {lowStock.length > 0 && (
            <ul className="mini-list">
              {lowStock.map((s) => (
                <li key={`${s.variantId}-${s.locationId}`}>
                  <span className="mini-main">{s.variant.product.title}</span>
                  <span className={s.onHand <= 0 ? "pill pill-danger" : "pill pill-warn"}>
                    {s.onHand <= 0 ? "out" : `${s.onHand} left`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Latest orders</h2>
            <Link href="/admin/orders" className="link">View all</Link>
          </div>
          {recent.length === 0 ? (
            <div className="rank-empty">No orders yet.</div>
          ) : (
            <ul className="mini-list">
              {recent.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/orders/${o.id}`} className="mini-link">
                    <span className="mini-main">
                      <span className="mono t-ink">{o.number}</span>
                      <span className="cell-sub">{o.channel.name}</span>
                    </span>
                    <span className="mini-end">
                      {showMoney && <span className="mono t-ink">{formatIdrShort(Number(o.total))}</span>}
                      <span className={statusPill(o.status)}>{statusLabel(o.status)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
