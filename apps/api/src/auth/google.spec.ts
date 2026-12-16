import { backofficeBase, decodeIdToken, googleAuthUrl, googleConfig, readCookie, verifiedEmail } from './google';

const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const good = { iss: 'https://accounts.google.com', aud: 'cid', exp: 2000, email: 'Staff@MediumFormat.id', email_verified: true };

describe('google sign-in helpers', () => {
  it('needs both client id and secret', () => {
    expect(googleConfig({ GOOGLE_CLIENT_ID: 'cid' })).toBeNull();
    const cfg = googleConfig({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', GOOGLE_AUTH_HOSTS: 'Office.mediumformat.info, ' });
    expect(cfg).toEqual({ clientId: 'cid', clientSecret: 's', hosts: ['office.mediumformat.info'] });
    expect(googleConfig({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's' })?.hosts).toContain('office.mediumformat.info');
  });

  it('finds the SPA base per host', () => {
    expect(backofficeBase('office.mediumformat.info')).toBe('/');
    expect(backofficeBase('mediumformat.info')).toBe('/backoffice/');
  });

  it('builds the Google URL with state', () => {
    const u = new URL(googleAuthUrl('cid', 'https://office.mediumformat.info/api/v1/auth/google/callback', 'st'));
    expect(u.searchParams.get('state')).toBe('st');
    expect(u.searchParams.get('redirect_uri')).toBe('https://office.mediumformat.info/api/v1/auth/google/callback');
  });

  it('reads cookies', () => {
    expect(readCookie('a=1; mf_gstate=abc', 'mf_gstate')).toBe('abc');
    expect(readCookie('xmf_gstate=abc', 'mf_gstate')).toBeNull();
    expect(readCookie(undefined, 'mf_gstate')).toBeNull();
  });

  it('accepts only verified emails for this client', () => {
    expect(verifiedEmail(decodeIdToken(token(good)), 'cid', 1000)).toBe('staff@mediumformat.id');
    expect(verifiedEmail(decodeIdToken(token({ ...good, aud: 'other' })), 'cid', 1000)).toBeNull();
    expect(verifiedEmail(decodeIdToken(token({ ...good, email_verified: false })), 'cid', 1000)).toBeNull();
    expect(verifiedEmail(decodeIdToken(token({ ...good, iss: 'evil' })), 'cid', 1000)).toBeNull();
    expect(verifiedEmail(decodeIdToken(token(good)), 'cid', 3000)).toBeNull();
    expect(verifiedEmail(decodeIdToken('garbage'), 'cid', 1000)).toBeNull();
  });
});
