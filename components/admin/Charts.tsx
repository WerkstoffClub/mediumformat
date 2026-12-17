import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { formatPct } from "@/lib/format";

// Server-rendered, dependency-free charts for the back office.
// Monochrome to match the admin system; every chart has a text equivalent.

type Point = { day: string; value: number };

const dayLabel = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function BarChart({
  data,
  format,
  label,
}: {
  data: Point[];
  format: (n: number) => string;
  label: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + d.value, 0);
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0] ?? { day: "", value: 0 });
  const w = 100 / Math.max(1, data.length);
  const gap = data.length > 45 ? 0.15 : data.length > 14 ? 0.3 : 0.6;

  return (
    <figure className="chart">
      <div className="chart-y" aria-hidden="true">
        <span>{format(max)}</span>
        <span>0</span>
      </div>
      <svg
        className="chart-svg"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${format(total)} total over ${data.length} days, peak ${format(peak.value)} on ${peak.day ? dayLabel(peak.day) : "—"}.`}
      >
        <line x1="0" x2="100" y1="0.5" y2="0.5" className="chart-grid" />
        <line x1="0" x2="100" y1="50" y2="50" className="chart-grid" />
        {data.map((d, i) => {
          const h = (d.value / max) * 100;
          return (
            <rect
              key={d.day}
              x={i * w + gap / 2}
              y={100 - h}
              width={Math.max(0.2, w - gap)}
              height={Math.max(h, d.value ? 0.8 : 0)}
              className={i === data.length - 1 ? "chart-bar is-last" : "chart-bar"}
            >
              <title>{`${dayLabel(d.day)}: ${format(d.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="chart-x" aria-hidden="true">
        <span>{data[0] ? dayLabel(data[0].day) : ""}</span>
        <span>{data.length ? "Today" : ""}</span>
      </figcaption>
    </figure>
  );
}

export function Delta({ value, invert = false }: { value: number | null; invert?: boolean }) {
  if (value === null) return <span className="delta neu">new</span>;
  if (Math.abs(value) < 0.005)
    return (
      <span className="delta neu">
        <Minus aria-hidden="true" /> 0%
      </span>
    );
  const good = invert ? value < 0 : value > 0;
  const Icon = value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`delta ${good ? "up" : "down"}`}>
      <Icon aria-hidden="true" />
      {formatPct(Math.abs(value))}
    </span>
  );
}

export function Kpi({
  label,
  value,
  delta,
  invert,
  hint,
}: {
  label: string;
  value: string;
  delta?: number | null;
  invert?: boolean;
  hint?: string;
}) {
  return (
    <div className="kpi">
      <div className="kpi-lbl">{label}</div>
      <div className="kpi-val">{value}</div>
      {(delta !== undefined || hint) && (
        <div className="kpi-foot">
          {delta !== undefined && <Delta value={delta} invert={invert} />}
          {hint && <span className="kpi-hint">{hint}</span>}
        </div>
      )}
    </div>
  );
}

export function RankList({
  rows,
  empty = "No data yet for this period.",
}: {
  rows: { label: string; value: number; display: string; sub?: string }[];
  empty?: string;
}) {
  if (!rows.length) return <div className="rank-empty">{empty}</div>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="rank">
      {rows.map((r) => (
        <li key={r.label} className="rank-row">
          <span className="rank-fill" style={{ width: `${(r.value / max) * 100}%` }} aria-hidden="true" />
          <span className="rank-label" title={r.label}>
            {r.label}
            {r.sub && <span className="rank-sub">{r.sub}</span>}
          </span>
          <span className="rank-val">{r.display}</span>
        </li>
      ))}
    </ol>
  );
}

export function Segmented({
  items,
  current,
  label,
}: {
  items: { key: string; label: string; href: string }[];
  current: string;
  label: string;
}) {
  return (
    <nav className="seg" aria-label={label}>
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          className={`seg-item${it.key === current ? " is-on" : ""}`}
          aria-current={it.key === current ? "page" : undefined}
          scroll={false}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
