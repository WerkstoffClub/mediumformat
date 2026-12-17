import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CampaignChannel } from '@prisma/client';
import { jwtSecret } from '../../auth/jwt-secrets';

/** Signed, non-expiring unsubscribe tokens: base64url("<subscriberId>.<E|W>").<hmac>. */
function secret(): string {
  return process.env.NEWSLETTER_SECRET || jwtSecret('JWT_SECRET');
}

function sign(payload: string) {
  return createHmac('sha256', secret()).update(`unsub:${payload}`).digest('base64url').slice(0, 32);
}

export function unsubscribeToken(subscriberId: string, channel: CampaignChannel): string {
  const payload = Buffer.from(`${subscriberId}.${channel === 'EMAIL' ? 'E' : 'W'}`).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyUnsubscribeToken(token: string | undefined | null): { subscriberId: string; channel: CampaignChannel } | null {
  const [payload, sig] = String(token ?? '').split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sign(payload));
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [subscriberId, ch] = Buffer.from(payload, 'base64url').toString().split('.');
  if (!subscriberId || (ch !== 'E' && ch !== 'W')) return null;
  return { subscriberId, channel: ch === 'E' ? 'EMAIL' : 'WHATSAPP' };
}

/** Public URL of the API (unsubscribe links in emails point here). */
export function publicApiBase(): string {
  return (process.env.NEWSLETTER_PUBLIC_URL ?? 'https://mediumformat.info').replace(/\/$/, '') + '/api/v1';
}

export function unsubscribeUrl(subscriberId: string, channel: CampaignChannel): string {
  return `${publicApiBase()}/newsletter/unsubscribe?t=${unsubscribeToken(subscriberId, channel)}`;
}
