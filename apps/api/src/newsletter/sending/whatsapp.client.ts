import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import type { SendResult } from './email.client';

export type WhatsAppProvider = 'cloud' | 'waha' | 'evolution';

export interface WaMessage {
  /** E.164 digits, no "+". */
  to: string;
  text: string;
  imageUrl?: string | null;
  template?: { name: string; lang: string; bodyParams?: string[] } | null;
}

/**
 * WhatsApp sender with three interchangeable gateways (WHATSAPP_PROVIDER):
 *
 *  - cloud     Meta WhatsApp Business Cloud API — official. Marketing to people who
 *              haven't messaged in the last 24h must use an approved template.
 *  - waha      WAHA, self-hosted WhatsApp HTTP API (github.com/devlikeapro/waha).
 *  - evolution Evolution API, self-hosted (github.com/evolution-foundation/evolution-api).
 *
 * WAHA and Evolution drive a normal WhatsApp account through WhatsApp Web: they are
 * unofficial and bulk sending can get the number banned, so the sender paces them hard.
 */
@Injectable()
export class WhatsAppClient {
  private readonly logger = new Logger(WhatsAppClient.name);

  get provider(): WhatsAppProvider | null {
    const p = (process.env.WHATSAPP_PROVIDER ?? '').toLowerCase();
    if (p === 'cloud' && process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_CLOUD_PHONE_ID) return 'cloud';
    if (p === 'waha' && process.env.WAHA_BASE_URL) return 'waha';
    if (p === 'evolution' && process.env.EVOLUTION_BASE_URL && process.env.EVOLUTION_INSTANCE) return 'evolution';
    return null;
  }

  get configured(): boolean {
    return this.provider !== null;
  }

  async send(m: WaMessage): Promise<SendResult> {
    const provider = this.provider;
    if (!provider) return { ok: false, error: 'WhatsApp not configured (WHATSAPP_PROVIDER)' };
    try {
      if (provider === 'cloud') return await this.sendCloud(m);
      if (provider === 'waha') return await this.sendWaha(m);
      return await this.sendEvolution(m);
    } catch (err) {
      const error = axios.isAxiosError(err)
        ? `${err.response?.status ?? ''} ${JSON.stringify(err.response?.data ?? err.message).slice(0, 300)}`.trim()
        : err instanceof Error ? err.message : String(err);
      this.logger.warn(`WhatsApp (${provider}) to ${m.to} failed: ${error}`);
      return { ok: false, error };
    }
  }

  private async sendCloud(m: WaMessage): Promise<SendResult> {
    const version = process.env.WHATSAPP_CLOUD_API_VERSION ?? 'v23.0';
    const url = `https://graph.facebook.com/${version}/${process.env.WHATSAPP_CLOUD_PHONE_ID}/messages`;
    let payload: Record<string, unknown>;
    if (m.template) {
      const components: unknown[] = [];
      if (m.imageUrl) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: m.imageUrl } }] });
      if (m.template.bodyParams?.length) {
        components.push({ type: 'body', parameters: m.template.bodyParams.map(text => ({ type: 'text', text })) });
      }
      payload = {
        type: 'template',
        template: { name: m.template.name, language: { code: m.template.lang }, ...(components.length ? { components } : {}) },
      };
    } else if (m.imageUrl) {
      payload = { type: 'image', image: { link: m.imageUrl, caption: m.text } };
    } else {
      payload = { type: 'text', text: { body: m.text, preview_url: true } };
    }
    const res = await axios.post(
      url,
      { messaging_product: 'whatsapp', recipient_type: 'individual', to: m.to, ...payload },
      { headers: { Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}` }, timeout: 20_000 },
    );
    return { ok: true, id: res.data?.messages?.[0]?.id };
  }

  private async sendWaha(m: WaMessage): Promise<SendResult> {
    const base = process.env.WAHA_BASE_URL!.replace(/\/$/, '');
    const session = process.env.WAHA_SESSION ?? 'default';
    const headers = process.env.WAHA_API_KEY ? { 'X-Api-Key': process.env.WAHA_API_KEY } : {};
    const chatId = `${m.to}@c.us`;
    const res = m.imageUrl
      ? await axios.post(`${base}/api/sendImage`, { session, chatId, file: { url: m.imageUrl }, caption: m.text }, { headers, timeout: 30_000 })
      : await axios.post(`${base}/api/sendText`, { session, chatId, text: m.text }, { headers, timeout: 30_000 });
    const raw = res.data?.id as string | { _serialized?: string } | undefined;
    return { ok: true, id: typeof raw === 'string' ? raw : raw?._serialized };
  }

  private async sendEvolution(m: WaMessage): Promise<SendResult> {
    const base = process.env.EVOLUTION_BASE_URL!.replace(/\/$/, '');
    const instance = encodeURIComponent(process.env.EVOLUTION_INSTANCE!);
    const headers = { apikey: process.env.EVOLUTION_API_KEY ?? '' };
    const res = m.imageUrl
      ? await axios.post(`${base}/message/sendMedia/${instance}`, { number: m.to, mediatype: 'image', media: m.imageUrl, caption: m.text }, { headers, timeout: 30_000 })
      : await axios.post(`${base}/message/sendText/${instance}`, { number: m.to, text: m.text }, { headers, timeout: 30_000 });
    return { ok: true, id: res.data?.key?.id };
  }
}
