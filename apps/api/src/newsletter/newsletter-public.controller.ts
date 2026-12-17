import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SubscribersService } from './subscribers.service';
import { verifyUnsubscribeToken } from './sending/unsubscribe-token';
import { normalizePhone } from './sending/phone';

// Minimal shapes of the Express objects we touch (no @types/express dependency, as in auth.controller).
interface Request {
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer;
}
interface Response {
  status(code: number): Response;
  type(t: string): Response;
  send(body: string): Response;
}

const STOP_WORDS = new Set(['stop', 'berhenti', 'unsubscribe', 'unsub', 'stop promo']);
const START_WORDS = new Set(['start', 'mulai', 'subscribe', 'langganan']);

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const page = (title: string, text: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
  `<body style="margin:0;background:#000;color:#fff;font-family:Geist,-apple-system,Segoe UI,Helvetica,Arial,sans-serif">` +
  `<main style="max-width:460px;margin:15vh auto;padding:0 24px;line-height:1.6"><p style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#888">Medium Format</p>` +
  `<h1 style="font-size:22px;font-weight:600;margin:8px 0 12px">${title}</h1><p style="color:#bbb;font-size:14px">${text}</p>` +
  `<p><a href="https://mediumformat.info" style="color:#fff">mediumformat.info</a></p></main></body></html>`;

type Inbound = { from: string; text: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Pull (sender, text) pairs out of a Meta Cloud API, WAHA or Evolution API webhook body. */
export function extractInbound(body: any): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of body?.entry ?? [])
    for (const change of entry?.changes ?? [])
      for (const m of change?.value?.messages ?? [])
        if (m?.from) out.push({ from: String(m.from), text: String(m?.text?.body ?? m?.button?.text ?? '') });
  if (body?.event === 'message' && body?.payload && !body.payload.fromMe) {
    out.push({ from: String(body.payload.from ?? ''), text: String(body.payload.body ?? '') });
  }
  if (String(body?.event ?? '').toLowerCase().replace('_', '.') === 'messages.upsert') {
    const d = body?.data;
    if (d && !d?.key?.fromMe) {
      out.push({
        from: String(d?.key?.remoteJid ?? ''),
        text: String(d?.message?.conversation ?? d?.message?.extendedTextMessage?.text ?? ''),
      });
    }
  }
  return out.filter(m => !m.from.includes('@g.us')); // ignore group chats
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Public newsletter endpoints: unsubscribe links and the WhatsApp opt-out webhook. No auth. */
@Controller('newsletter')
export class NewsletterPublicController {
  constructor(private subs: SubscribersService) {}

  /** Link in every campaign email / WhatsApp message. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('unsubscribe')
  async unsubscribePage(@Query('t') t: string | undefined, @Res() res: Response) {
    const parsed = verifyUnsubscribeToken(t);
    if (!parsed) return res.status(400).type('html').send(page('Link not valid', 'This unsubscribe link is invalid or incomplete.'));
    await this.subs.optOut(parsed.subscriberId, parsed.channel);
    const what = parsed.channel === 'EMAIL' ? 'emails' : 'WhatsApp messages';
    return res.type('html').send(page("You're unsubscribed", `You won't get Medium Format newsletter ${what} any more. Kamu sudah berhenti berlangganan.`));
  }

  /** RFC 8058 one-click unsubscribe (the "Unsubscribe" button in Gmail / Apple Mail). */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('unsubscribe')
  @HttpCode(200)
  async unsubscribeOneClick(@Query('t') t: string | undefined) {
    const parsed = verifyUnsubscribeToken(t);
    if (!parsed) throw new ForbiddenException('Invalid token');
    await this.subs.optOut(parsed.subscriberId, parsed.channel);
    return { ok: true };
  }

  /** Meta Cloud API webhook verification handshake. */
  @Get('whatsapp/webhook')
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response) {
    const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (expected && mode === 'subscribe' && token && safeEqual(token, expected)) return res.type('text/plain').send(challenge ?? '');
    return res.status(403).send('forbidden');
  }

  /**
   * Inbound WhatsApp messages. "STOP"/"BERHENTI" opts the number out of WhatsApp campaigns,
   * "START"/"MULAI" opts it in. Meta signs with X-Hub-Signature-256 (WHATSAPP_CLOUD_APP_SECRET);
   * WAHA / Evolution call …/whatsapp/webhook?token=<WHATSAPP_WEBHOOK_TOKEN>.
   */
  @Post('whatsapp/webhook')
  @HttpCode(200)
  async inbound(@Req() req: Request & { rawBody?: Buffer }, @Query('token') token: string | undefined, @Body() body: unknown) {
    if (!this.authorized(req, token)) throw new UnauthorizedException();
    let changed = 0;
    for (const m of extractInbound(body)) {
      const phone = normalizePhone(m.from.split('@')[0]);
      const word = m.text.trim().toLowerCase();
      if (!phone) continue;
      if (STOP_WORDS.has(word)) changed += await this.subs.whatsappOptOut(phone);
      else if (START_WORDS.has(word)) changed += await this.subs.whatsappOptIn(phone);
    }
    return { ok: true, changed };
  }

  private authorized(req: Request & { rawBody?: Buffer }, token: string | undefined): boolean {
    const shared = process.env.WHATSAPP_WEBHOOK_TOKEN;
    if (shared && token && safeEqual(token, shared)) return true;
    const appSecret = process.env.WHATSAPP_CLOUD_APP_SECRET;
    const sig = req.headers['x-hub-signature-256'];
    if (appSecret && typeof sig === 'string' && req.rawBody) {
      const expected = 'sha256=' + createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
      return safeEqual(sig, expected);
    }
    return false;
  }
}
