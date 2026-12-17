import { fromWibInput, toWibInput, wibNow } from './wib';

it('is already the next day at 00:30 in Jakarta', () => {
  expect(wibNow(Date.parse('2026-12-31T17:30:00Z')).toISOString().slice(0, 10)).toBe('2027-01-01');
});

it('round-trips datetime-local values in Jakarta time', () => {
  expect(toWibInput('2026-12-17T03:15:00Z')).toBe('2026-12-17T10:15');
  expect(fromWibInput('2026-12-17T10:15')).toBe('2026-12-17T03:15:00.000Z');
  expect(fromWibInput('')).toBeNull();
});
