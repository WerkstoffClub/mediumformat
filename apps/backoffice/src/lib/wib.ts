/** `now` shifted so its UTC fields read as Jakarta wall time. Sales are grouped by
 *  Jakarta day, so "today" must be too (UTC is still on yesterday until 07:00). */
export const wibNow = (now = Date.now()) => new Date(now + 7 * 3600_000);

/** ISO instant → value for <input type="datetime-local">, in Jakarta wall time (the shop's clock, whatever the browser's zone). */
export const toWibInput = (iso: string | Date) => wibNow(new Date(iso).getTime()).toISOString().slice(0, 16);

/** <input type="datetime-local"> value read as Jakarta wall time → ISO instant; null when empty or invalid. */
export const fromWibInput = (v: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}:00+07:00`);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
