"use client";

import NumberFlow from "@number-flow/react";

// Animated IDR / count figure (rolls digits when the value changes, e.g. the
// POS total as items are scanned). Matches formatIdr(): "IDR 850,000".
// NumberFlow respects prefers-reduced-motion by default.
export function Money({ value }: { value: number | string | null | undefined }) {
  const n = Math.round(Number(value ?? 0)) || 0;
  return <NumberFlow value={n} prefix="IDR " locales="en-US" format={{ maximumFractionDigits: 0 }} />;
}

export function Count({ value }: { value: number }) {
  return <NumberFlow value={value} locales="en-US" />;
}
