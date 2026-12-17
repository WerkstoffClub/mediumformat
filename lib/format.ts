// Indonesian Rupiah formatting. Display style: "IDR 850,000".
// We store amounts as Prisma Decimal (string-safe).

export function formatIdr(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "IDR 0";
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return "IDR 0";
  return `IDR ${Math.round(n).toLocaleString("en-US")}`;
}

export function parseIdr(input: string): number {
  return Number(input.replace(/[^0-9.-]/g, ""));
}

/** Compact IDR for tight spaces: "IDR 12.4M", "IDR 850K". */
export function formatIdrShort(value: number): string {
  const n = Math.round(value);
  const abs = Math.abs(n);
  const fmt = (v: number, s: string) => `IDR ${(n < 0 ? "-" : "")}${v.toFixed(v < 10 ? 1 : 0).replace(/\.0$/, "")}${s}`;
  if (abs >= 1e9) return fmt(abs / 1e9, "B");
  if (abs >= 1e6) return fmt(abs / 1e6, "M");
  if (abs >= 1e3) return fmt(abs / 1e3, "K");
  return `IDR ${n}`;
}

export function formatPct(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits).replace(/\.0$/, "")}%`;
}
