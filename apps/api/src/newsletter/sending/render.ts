import { marked } from 'marked';
import type { CampaignChannel } from '@prisma/client';
import { unsubscribeUrl } from './unsubscribe-token';

/**
 * Merge tags, usable in subject and body on both channels:
 *   {{name}}  {{first_name}}  {{email}}  {{unsubscribe_url}}
 * Email bodies are Markdown (raw HTML allowed); WhatsApp bodies are plain text
 * with WhatsApp formatting (*bold* _italic_ ~strike~).
 */
export interface MergeSubscriber {
  id: string;
  name: string | null;
  email: string | null;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'kawan';
}

export function mergeTags(text: string, s: MergeSubscriber, channel: CampaignChannel, html = false): string {
  const esc = html ? escapeHtml : (v: string) => v;
  return text
    .replace(/\{\{\s*name\s*\}\}/g, () => esc(s.name?.trim() || firstName(null)))
    .replace(/\{\{\s*first_name\s*\}\}/g, () => esc(firstName(s.name)))
    .replace(/\{\{\s*email\s*\}\}/g, () => esc(s.email ?? ''))
    .replace(/\{\{\s*unsubscribe_url\s*\}\}/g, () => unsubscribeUrl(s.id, channel));
}

export function renderEmail(
  c: { subject: string; previewText: string | null; body: string },
  s: MergeSubscriber,
): { subject: string; html: string; text: string; unsubscribeUrl: string } {
  const unsub = unsubscribeUrl(s.id, 'EMAIL');
  const md = mergeTags(c.body, s, 'EMAIL');
  const content = marked.parse(md, { async: false, gfm: true, breaks: true }) as string;
  const preheader = c.previewText
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(mergeTags(c.previewText, s, 'EMAIL'))}</div>`
    : '';
  const footer = c.body.includes('unsubscribe_url')
    ? ''
    : `<p style="margin-top:32px;font-size:12px;color:#888">You're receiving this because you subscribed to Medium Format. <a href="${unsub}" style="color:#888">Unsubscribe</a>.</p>`;
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;padding:24px;background:#f4f4f4;font-family:Geist,-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">` +
    `${preheader}<div style="max-width:600px;margin:0 auto;background:#fff;padding:28px;border-radius:8px;line-height:1.6;font-size:15px">` +
    `${content}${footer}</div><p style="text-align:center;font-size:11px;color:#999;margin-top:16px">Medium Format · Jakarta</p></body></html>`;
  const text = `${md}\n\n—\nUnsubscribe: ${unsub}`;
  return { subject: mergeTags(c.subject, s, 'EMAIL'), html, text, unsubscribeUrl: unsub };
}

export function renderWhatsApp(body: string, s: MergeSubscriber): string {
  const text = mergeTags(body, s, 'WHATSAPP');
  const optOut = process.env.WHATSAPP_OPTOUT_FOOTER ?? 'Balas STOP untuk berhenti menerima pesan ini.';
  return optOut && !/\bSTOP\b/i.test(text) ? `${text}\n\n_${optOut}_` : text;
}
