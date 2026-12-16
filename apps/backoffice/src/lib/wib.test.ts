import { wibNow } from './wib';

it('is already the next day at 00:30 in Jakarta', () => {
  expect(wibNow(Date.parse('2026-12-31T17:30:00Z')).toISOString().slice(0, 10)).toBe('2027-01-01');
});
