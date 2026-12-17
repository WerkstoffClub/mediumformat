/** Normalise an Indonesian-first phone number to E.164 digits without "+". */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = String(raw).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `62${d.slice(1)}`;
  else if (d.startsWith('8')) d = `62${d}`;
  d = d.replace(/\D/g, '');
  return d.length >= 9 && d.length <= 15 ? d : null;
}

export const isEmail = (s: string | null | undefined): s is string =>
  !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
