/**
 * Google sign-in for staff (authorization-code flow, server side).
 *
 * The API sends the browser to Google, Google returns to
 * `https://<host>/api/v1/auth/google/callback`, and the API swaps the code for an ID token
 * directly with Google's token endpoint. Only an existing, active, non-customer user whose
 * email matches can sign in: Google never creates accounts here.
 *
 * Pure helpers live in this file so they can be unit-tested without Nest or the network.
 */

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  hosts: string[];
}

export const DEFAULT_GOOGLE_HOSTS = ['office.mediumformat.info', 'pos.mediumformat.info', 'mediumformat.info'];

/** Null when Google sign-in is not configured (the button then reports it as unavailable). */
export function googleConfig(env: NodeJS.ProcessEnv = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const hosts = (env.GOOGLE_AUTH_HOSTS ?? DEFAULT_GOOGLE_HOSTS.join(','))
    .split(',')
    .map(h => h.trim().toLowerCase())
    .filter(Boolean);
  return { clientId, clientSecret, hosts };
}

/** Where the back-office SPA lives on a host: the apex serves it under /backoffice/. */
export function backofficeBase(host: string): string {
  const h = host.toLowerCase();
  return h === 'mediumformat.info' || h === 'www.mediumformat.info' ? '/backoffice/' : '/';
}

export function redirectUri(host: string): string {
  return `https://${host.toLowerCase()}/api/v1/auth/google/callback`;
}

export function googleAuthUrl(clientId: string, redirect: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email',
    state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Reads one cookie from a Cookie header. */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/**
 * Payload of an ID token. The token comes straight from Google's token endpoint over TLS in
 * the code flow, so its signature need not be re-checked (OpenID Connect Core 3.1.3.7); the
 * claims still are.
 */
export function decodeIdToken(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** The verified email of an ID token meant for this client, or null. */
export function verifiedEmail(claims: Record<string, unknown> | null, clientId: string, nowSec: number): string | null {
  if (!claims) return null;
  const iss = claims.iss;
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') return null;
  if (claims.aud !== clientId) return null;
  if (typeof claims.exp !== 'number' || claims.exp < nowSec) return null;
  if (claims.email_verified !== true) return null;
  return typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
}
