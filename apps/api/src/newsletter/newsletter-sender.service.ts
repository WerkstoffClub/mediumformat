import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { CampaignChannel, NewsletterCampaign, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailClient, type SendResult } from './sending/email.client';
import { WhatsAppClient } from './sending/whatsapp.client';
import { normalizePhone } from './sending/phone';
import { firstName, renderEmail, renderWhatsApp, type MergeSubscriber } from './sending/render';

const TICK_MS = 30_000;
const BATCH = 25;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

type Sendable = Pick<
  NewsletterCampaign,
  'channel' | 'subject' | 'previewText' | 'body' | 'waTemplateName' | 'waTemplateLang' | 'imageUrl'
>;

/** Who a campaign goes to: subscribed on that channel and carrying every audience tag. */
export function audienceWhere(channel: CampaignChannel, tags: string[] = []): Prisma.NewsletterSubscriberWhereInput {
  return {
    unsubscribedAt: null,
    ...(channel === 'EMAIL' ? { emailOptIn: true, email: { not: null } } : { waOptIn: true, phone: { not: null } }),
    ...(tags.length ? { tags: { hasEvery: tags } } : {}),
  };
}

/**
 * Delivers newsletter campaigns. Every 30s it picks up SCHEDULED campaigns whose
 * time has come (and resumes any left SENDING by a restart), snapshots the
 * audience into NewsletterDelivery rows, then sends them one by one with a
 * per-channel pace. One campaign at a time.
 */
@Injectable()
export class NewsletterSenderService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NewsletterSenderService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private prisma: PrismaService, private email: EmailClient, private wa: WhatsAppClient) {}

  onApplicationBootstrap() {
    if (process.env.NEWSLETTER_SENDER === 'off') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  channels() {
    return {
      email: { configured: this.email.configured, provider: this.email.configured ? 'smtp' : null, from: this.email.from },
      whatsapp: { configured: this.wa.configured, provider: this.wa.provider },
    };
  }

  /** Run due campaigns now. Safe to call concurrently: only one pass runs at a time. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const next = await this.prisma.newsletterCampaign.findFirst({
          where: {
            OR: [{ status: 'SENDING' }, { status: 'SCHEDULED', scheduledAt: { lte: new Date() } }],
          },
          orderBy: [{ status: 'desc' }, { scheduledAt: 'asc' }],
        });
        if (!next) break;
        await this.run(next.id);
      }
    } catch (err) {
      this.logger.error(`Newsletter pass failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.running = false;
    }
  }

  /** Milliseconds to wait between two messages on a channel. */
  private gap(channel: CampaignChannel): number {
    if (channel === 'EMAIL') return Math.ceil(60_000 / Math.max(1, Number(process.env.EMAIL_RATE_PER_MIN ?? 120)));
    const official = this.wa.provider === 'cloud';
    const perMin = Number(process.env.WHATSAPP_RATE_PER_MIN || (official ? 600 : 15));
    const base = Math.ceil(60_000 / Math.max(1, perMin));
    // Jitter for the unofficial gateways: a perfectly regular rhythm looks like a bot.
    return official ? base : base + Math.floor(Math.random() * base * 0.5);
  }

  /** Snapshot the audience into delivery rows (idempotent) and return the total. */
  async materialize(c: NewsletterCampaign): Promise<number> {
    const subs = await this.prisma.newsletterSubscriber.findMany({
      where: audienceWhere(c.channel, c.audienceTags),
      select: { id: true, email: true, phone: true },
    });
    const rows = subs
      .map(s => ({ campaignId: c.id, subscriberId: s.id, address: c.channel === 'EMAIL' ? s.email : normalizePhone(s.phone) }))
      .filter((r): r is { campaignId: string; subscriberId: string; address: string } => !!r.address);
    if (rows.length) await this.prisma.newsletterDelivery.createMany({ data: rows, skipDuplicates: true });
    const total = await this.prisma.newsletterDelivery.count({ where: { campaignId: c.id } });
    await this.prisma.newsletterCampaign.update({ where: { id: c.id }, data: { recipientCount: total } });
    return total;
  }

  private async refreshCounts(campaignId: string) {
    const g = await this.prisma.newsletterDelivery.groupBy({ by: ['status'], where: { campaignId }, _count: { _all: true } });
    const n = (s: string) => g.find(x => x.status === s)?._count._all ?? 0;
    return this.prisma.newsletterCampaign.update({
      where: { id: campaignId },
      data: { sentCount: n('SENT'), failedCount: n('FAILED') },
    });
  }

  /** Send one campaign message to one person (also used for test sends). */
  deliver(c: Sendable, s: MergeSubscriber, address: string): Promise<SendResult> {
    if (c.channel === 'EMAIL') {
      const m = renderEmail({ subject: c.subject, previewText: c.previewText, body: c.body }, s);
      return this.email.send({ to: address, subject: m.subject, html: m.html, text: m.text, unsubscribeUrl: m.unsubscribeUrl });
    }
    return this.wa.send({
      to: address,
      text: renderWhatsApp(c.body, s),
      imageUrl: c.imageUrl,
      template: c.waTemplateName
        ? {
            name: c.waTemplateName,
            lang: c.waTemplateLang || 'id',
            // A template preview using {{1}} gets the first name there.
            bodyParams: /\{\{1\}\}/.test(c.body) ? [firstName(s.name)] : [],
          }
        : null,
    });
  }

  async run(campaignId: string): Promise<void> {
    let c = await this.prisma.newsletterCampaign.findUnique({ where: { id: campaignId } });
    if (!c || (c.status !== 'SCHEDULED' && c.status !== 'SENDING')) return;

    c = await this.prisma.newsletterCampaign.update({
      where: { id: c.id },
      data: { status: 'SENDING', startedAt: c.startedAt ?? new Date() },
    });
    const total = await this.materialize(c);
    this.logger.log(`Sending "${c.subject}" (${c.channel}) to ${total}`);

    for (;;) {
      const batch = await this.prisma.newsletterDelivery.findMany({
        where: { campaignId: c.id, status: 'PENDING' },
        include: { subscriber: { select: { id: true, name: true, email: true, emailOptIn: true, waOptIn: true, unsubscribedAt: true } } },
        take: BATCH,
      });
      if (!batch.length) break;

      const fresh = await this.prisma.newsletterCampaign.findUnique({ where: { id: c.id }, select: { status: true } });
      if (fresh?.status !== 'SENDING') {
        this.logger.log(`"${c.subject}" stopped (${fresh?.status ?? 'deleted'})`);
        if (fresh) await this.refreshCounts(c.id);
        return;
      }

      for (const d of batch) {
        const sub = d.subscriber;
        const still = !sub.unsubscribedAt && (c.channel === 'EMAIL' ? sub.emailOptIn : sub.waOptIn);
        if (!still) {
          await this.prisma.newsletterDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', error: 'Unsubscribed' } });
          continue;
        }
        const res = await this.deliver(c, sub, d.address);
        await this.prisma.newsletterDelivery.update({
          where: { id: d.id },
          data: res.ok
            ? { status: 'SENT', sentAt: new Date(), providerMessageId: res.id ?? null }
            : { status: 'FAILED', error: (res.error ?? 'unknown').slice(0, 500) },
        });
        await sleep(this.gap(c.channel));
      }
      await this.refreshCounts(c.id);
    }

    const done = await this.refreshCounts(c.id);
    await this.prisma.newsletterCampaign.updateMany({
      where: { id: c.id, status: 'SENDING' },
      data: { status: done.sentCount === 0 && done.failedCount > 0 ? 'FAILED' : 'SENT', sentAt: new Date() },
    });
    this.logger.log(`"${c.subject}" done: ${done.sentCount} sent, ${done.failedCount} failed`);
  }
}
