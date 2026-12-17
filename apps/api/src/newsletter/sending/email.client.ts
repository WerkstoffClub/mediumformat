import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
}

/**
 * SMTP sender for newsletter email. Works with any SMTP relay: Brevo, Amazon SES,
 * Mailgun, Resend (smtp.resend.com), Postmark, a self-hosted Postal, …
 * Unset SMTP_HOST ⇒ `configured` is false and nothing is sent.
 */
@Injectable()
export class EmailClient {
  private readonly logger = new Logger(EmailClient.name);
  private transporter?: Transporter;

  get configured(): boolean {
    return Boolean(process.env.SMTP_HOST);
  }

  get from(): string {
    return process.env.NEWSLETTER_FROM ?? process.env.SMTP_FROM ?? 'Medium Format <newsletter@mediumformat.info>';
  }

  private transport(): Transporter {
    if (!this.transporter) {
      const port = Number(process.env.SMTP_PORT ?? 587);
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        pool: true,
        maxConnections: 2,
      });
    }
    return this.transporter;
  }

  async send(msg: { to: string; subject: string; html: string; text: string; unsubscribeUrl?: string }): Promise<SendResult> {
    if (!this.configured) return { ok: false, error: 'Email not configured (SMTP_HOST)' };
    try {
      const info = await this.transport().sendMail({
        from: this.from,
        replyTo: process.env.NEWSLETTER_REPLY_TO || undefined,
        to: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        headers: msg.unsubscribeUrl
          ? { 'List-Unsubscribe': `<${msg.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
          : undefined,
      });
      return { ok: true, id: info.messageId };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Email to ${msg.to} failed: ${error}`);
      return { ok: false, error };
    }
  }
}
