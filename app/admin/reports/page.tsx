import Link from "next/link";
import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatIdr, formatIdrShort, formatPct } from "@/lib/format";
import {
  RANGES,
  delta,
  financeReport,
  parseRange,
  periodFor,
  visitorReport,
  type RangeKey,
} from "@/lib/analytics";
import { BarChart, Kpi, RankList, Segmented } from "@/components/admin/Charts";

export const dynamic = "force-dynamic";

type Tab = "visitors" | "finance";

const count = (n: number) => n.toLocaleString("en-US");
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => {
  try {
    return /^[A-Z]{2}$/.test(code) ? (regionNames.of(code) ?? code) : code;
  } catch {
    return code;
  }
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const session = await auth();
  const role = session?.user?.role;
  const canSales = can(role, "reports.sales");
  const canFinance = can(role, "reports.financial");
  const range = parseRange(sp.range);
  const wanted = sp.tab === "finance" ? "finance" : "visitors";
  const tab: Tab = wanted === "finance" && !canFinance ? "visitors" : wanted;

  if (!canSales) {
    return (
      <Header range={range} tab={tab} canFinance={false}>
        <div className="coming">Your role can’t view reports. Ask an admin for access.</div>
      </Header>
    );
  }

  const p = periodFor(RANGES[range].days);

  return (
    <Header range={range} tab={tab} canFinance={canFinance}>
      {tab === "finance" ? <Finance p={p} range={range} /> : <Visitors p={p} range={range} />}
    </Header>
  );
}

function Header({
  range,
  tab,
  canFinance,
  children,
}: {
  range: RangeKey;
  tab: Tab;
  canFinance: boolean;
  children: React.ReactNode;
}) {
  const href = (t: Tab, r: RangeKey) => `/admin/reports?tab=${t}&range=${r}`;
  return (
    <>
      <div className="greet">
        <div>
          <h1 className="greet-h1">Analytics</h1>
          <p className="greet-sub">
            Last {RANGES[range].label}, compared with the {RANGES[range].label} before.
          </p>
        </div>
      </div>
      <div className="report-bar">
        <Segmented
          label="Report"
          current={tab}
          items={[
            { key: "visitors", label: "Visitors", href: href("visitors", range) },
            ...(canFinance ? [{ key: "finance", label: "Finance", href: href("finance", range) }] : []),
          ]}
        />
        <Segmented
          label="Date range"
          current={range}
          items={(Object.keys(RANGES) as RangeKey[]).map((r) => ({
            key: r,
            label: r.toUpperCase(),
            href: href(tab, r),
          }))}
        />
      </div>
      {children}
    </>
  );
}

async function Visitors({ p, range }: { p: ReturnType<typeof periodFor>; range: RangeKey }) {
  const v = await visitorReport(p);
  const t = v.totals;
  const funnelTop = Math.max(1, v.funnel[0].value);

  return (
    <>
      <div className="kpis">
        <Kpi label="Visitors" value={count(t.visitors)} delta={delta(t.visitors, v.prev.visitors)} />
        <Kpi label="Page views" value={count(t.views)} delta={delta(t.views, v.prev.views)} hint={`${v.viewsPerSession.toFixed(1)} / session`} />
        <Kpi label="Conversion" value={formatPct(v.conversion, 2)} delta={delta(v.conversion, v.prevConversion)} hint="web orders ÷ sessions" />
        <Kpi label="Bounce rate" value={formatPct(v.bounceRate, 0)} delta={delta(v.bounceRate, v.prevBounceRate)} invert hint="1-page sessions" />
      </div>

      <section className="panel">
        <div className="panel-hdr">
          <h2 className="panel-title">Daily visitors</h2>
          <span className="panel-meta">{count(t.sessions)} sessions</span>
        </div>
        <div className="panel-body">
          {t.views ? (
            <BarChart data={v.visitorsSeries} format={count} label="Daily visitors" />
          ) : (
            <EmptyTracking />
          )}
        </div>
      </section>

      <div className="report-grid">
        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Top pages</h2>
            <span className="panel-meta">visitors</span>
          </div>
          <RankList rows={v.pages.map((r) => ({ label: r.key ?? "/", value: r.visitors, display: count(r.visitors), sub: `${count(r.views)} views` }))} />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Traffic sources</h2>
            <span className="panel-meta">visitors</span>
          </div>
          <RankList rows={v.referrers.map((r) => ({ label: r.key, value: r.visitors, display: count(r.visitors) }))} />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Shopping funnel</h2>
            <span className="panel-meta">% of sessions</span>
          </div>
          <RankList
            rows={v.funnel.map((s) => ({
              label: s.label,
              value: s.value,
              display: formatPct(s.value / funnelTop, s.value / funnelTop < 0.1 ? 1 : 0),
              sub: count(s.value),
            }))}
          />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Devices</h2>
            <span className="panel-meta">share of visitors</span>
          </div>
          <RankList
            rows={v.devices.map((d) => ({
              label: d.key ? d.key[0].toUpperCase() + d.key.slice(1) : "Unknown",
              value: d.visitors,
              display: formatPct(d.visitors / Math.max(1, t.visitors), 0),
            }))}
          />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Countries</h2>
            <span className="panel-meta">visitors</span>
          </div>
          <RankList rows={v.countries.map((c) => ({ label: countryName(c.key), value: c.visitors, display: count(c.visitors) }))} empty="Country appears once the site runs behind Cloudflare." />
        </section>
      </div>
      <p className="report-note">
        Cookieless, first-party counting: no IP addresses are stored and visitors are counted once
        per day. Range: {range.toUpperCase()}, Jakarta time.
      </p>
    </>
  );
}

function EmptyTracking() {
  return (
    <div className="rank-empty">
      No visits recorded yet. Tracking starts as soon as people browse the storefront.
    </div>
  );
}

async function Finance({ p, range }: { p: ReturnType<typeof periodFor>; range: RangeKey }) {
  const f = await financeReport(p);
  const totalNet = Math.max(1, f.net);

  return (
    <>
      <div className="kpis">
        <Kpi label="Net sales" value={formatIdrShort(f.net)} delta={delta(f.net, f.prevNet)} hint={`${count(f.cur.orders)} paid orders`} />
        <Kpi label="Gross profit" value={formatIdrShort(f.profit)} delta={delta(f.profit, f.prevProfit)} hint={`${formatPct(f.margin, 0)} margin`} />
        <Kpi label="Avg. order" value={formatIdrShort(f.aov)} delta={delta(f.aov, f.prevAov)} />
        <Kpi label="Awaiting payment" value={formatIdrShort(f.pending.amount)} hint={`${count(f.pending.count)} open orders`} />
      </div>

      <section className="panel">
        <div className="panel-hdr">
          <h2 className="panel-title">Daily net sales</h2>
          <span className="panel-meta">{formatIdr(f.net)}</span>
        </div>
        <div className="panel-body">
          {f.cur.orders ? (
            <BarChart data={f.netSeries} format={formatIdrShort} label="Daily net sales" />
          ) : (
            <div className="rank-empty">No paid orders in this period.</div>
          )}
        </div>
      </section>

      <div className="report-grid">
        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Profit &amp; loss</h2>
            <span className="panel-meta">IDR</span>
          </div>
          <dl className="ledger">
            <div><dt>Gross sales</dt><dd>{formatIdr(f.cur.gross)}</dd></div>
            <div><dt>Discounts</dt><dd>−{formatIdr(f.cur.discount)}</dd></div>
            <div className="is-sum"><dt>Net sales</dt><dd>{formatIdr(f.net)}</dd></div>
            <div>
              <dt>
                Cost of goods
                <span className="ledger-note">
                  {f.cogsCoverage < 0.999
                    ? `estimated from PO costs · ${formatPct(f.cogsCoverage, 0)} of sales costed`
                    : "from purchase-order costs"}
                </span>
              </dt>
              <dd>−{formatIdr(f.cogs)}</dd>
            </div>
            <div><dt>Channel &amp; payment fees</dt><dd>−{formatIdr(f.cur.fees)}</dd></div>
            <div className="is-sum"><dt>Gross profit</dt><dd>{formatIdr(f.profit)}</dd></div>
            <div className="is-quiet"><dt>PPN collected</dt><dd>{formatIdr(f.cur.tax)}</dd></div>
            <div className="is-quiet"><dt>Shipping collected</dt><dd>{formatIdr(f.cur.shipping)}</dd></div>
            <div className="is-quiet"><dt>Refunded ({count(f.refunds.count)})</dt><dd>{formatIdr(f.refunds.amount)}</dd></div>
            <div className="is-quiet">
              <dt>
                <Link href="/admin/purchase-orders" className="link">Stock purchased ({count(f.purchases.count)} POs)</Link>
              </dt>
              <dd>{formatIdr(f.purchases.amount)}</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Sales by channel</h2>
            <span className="panel-meta">net sales</span>
          </div>
          <RankList
            rows={f.channels.map((c) => ({
              label: c.name,
              value: c.net,
              display: formatIdrShort(c.net),
              sub: `${count(c.orders)} orders · ${formatPct(c.net / totalNet, 0)}`,
            }))}
            empty="No paid orders in this period."
          />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Payment methods</h2>
            <span className="panel-meta">collected</span>
          </div>
          <RankList
            rows={f.methods.map((m) => ({
              label: m.key.replace(/_/g, " "),
              value: m.amount,
              display: formatIdrShort(m.amount),
              sub: `${count(m.count)} payments`,
            }))}
            empty="No settled payments in this period."
          />
        </section>

        <section className="panel">
          <div className="panel-hdr">
            <h2 className="panel-title">Top releases</h2>
            <span className="panel-meta">revenue</span>
          </div>
          <RankList
            rows={f.products.map((r) => ({
              label: r.name,
              value: r.revenue,
              display: formatIdrShort(r.revenue),
              sub: `${count(r.qty)} sold`,
            }))}
            empty="Nothing sold in this period."
          />
        </section>
      </div>
      <p className="report-note">
        Paid, packed, shipped and completed orders, by order date ({range.toUpperCase()}, Jakarta
        time). Net sales exclude PPN and shipping.
      </p>
    </>
  );
}
