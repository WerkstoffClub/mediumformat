import { homePath } from './home';

it('opens the register on the pos host and the dashboard elsewhere', () => {
  expect(homePath('pos.mediumformat.info')).toBe('/pos');
  expect(homePath('office.mediumformat.info')).toBe('/dashboard');
  expect(homePath('mediumformat.info')).toBe('/dashboard');
});
