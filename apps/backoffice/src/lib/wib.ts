/** `now` shifted so its UTC fields read as Jakarta wall time. Sales are grouped by
 *  Jakarta day, so "today" must be too (UTC is still on yesterday until 07:00). */
export const wibNow = (now = Date.now()) => new Date(now + 7 * 3600_000);
