import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CampaignChannel, CampaignStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NewsletterSenderService, audienceWhere } from './newsletter-sender.service';
import { isEmail, normalizePhone } from './sending/phone';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { CampaignFilterDto } from './dto/filter.dto';

@Injectable()
export class CampaignsService {
  constructor(private prisma: PrismaService, private sender: NewsletterSenderService) {}

  private static tags(raw: string[] | undefined): string[] | undefined {
    if (!raw) return undefined;
    return Array.from(new Set(raw.map(t => t.trim()).filter(Boolean)));
  }

  /** Only drafts and scheduled campaigns can be edited. */
  private async editable(id: string) {
    const c = await this.findOne(id);
    if (c.status !== 'DRAFT' && c.status !== 'SCHEDULED') {
      throw new ConflictException('This campaign has already been sent — duplicate it to change it.');
    }
    return c;
  }

  async findAll(f: CampaignFilterDto) {
    const page = Math.max(1, Number(f.page ?? 1));
    const limit = Math.min(100, Number(f.limit ?? 25));
    const where: Prisma.NewsletterCampaignWhereInput = {};
    if (f.status) where.status = f.status as CampaignStatus;
    if (f.q) where.subject = { contains: f.q, mode: 'insensitive' };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.newsletterCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.newsletterCampaign.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async findOne(id: string) {
    const c = await this.prisma.newsletterCampaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Campaign not found');
    return c;
  }

  create(body: CreateCampaignDto) {
    return this.prisma.newsletterCampaign.create({
      data: {
        subject: body.subject,
        previewText: body.previewText,
        body: body.body,
        status: (body.status ?? 'DRAFT') as CampaignStatus,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        recipientCount: body.recipientCount ?? 0,
        channel: (body.channel ?? 'EMAIL') as CampaignChannel,
        audienceTags: CampaignsService.tags(body.audienceTags) ?? [],
        waTemplateName: body.waTemplateName || null,
        waTemplateLang: body.waTemplateLang || null,
        imageUrl: body.imageUrl || null,
      },
    });
  }

  async update(id: string, body: UpdateCampaignDto) {
    await this.editable(id);
    const data: Prisma.NewsletterCampaignUpdateInput = {};
    if (body.subject !== undefined) data.subject = body.subject;
    if (body.previewText !== undefined) data.previewText = body.previewText;
    if (body.body !== undefined) data.body = body.body;
    if (body.status !== undefined) data.status = body.status as CampaignStatus;
    if (body.scheduledAt !== undefined) {
      data.scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
    }
    if (body.recipientCount !== undefined) data.recipientCount = body.recipientCount;
    if (body.channel !== undefined) data.channel = body.channel as CampaignChannel;
    if (body.audienceTags !== undefined) data.audienceTags = CampaignsService.tags(body.audienceTags);
    if (body.waTemplateName !== undefined) data.waTemplateName = body.waTemplateName || null;
    if (body.waTemplateLang !== undefined) data.waTemplateLang = body.waTemplateLang || null;
    if (body.imageUrl !== undefined) data.imageUrl = body.imageUrl || null;
    return this.prisma.newsletterCampaign.update({ where: { id }, data });
  }

  /** Queue for immediate delivery; the sender picks it up within seconds. */
  async sendNow(id: string) {
    const c = await this.editable(id);
    if (!c.body.trim() || !c.subject.trim()) throw new BadRequestException('Subject and body are required.');
    const ch = this.sender.channels();
    if (c.channel === 'EMAIL' && !ch.email.configured) throw new BadRequestException('Email sending is not set up (SMTP_HOST).');
    if (c.channel === 'WHATSAPP' && !ch.whatsapp.configured) throw new BadRequestException('WhatsApp sending is not set up (WHATSAPP_PROVIDER).');
    // Straight to SENDING (the sender resumes SENDING campaigns), guarded so a double
    // click or a concurrent schedule can't start it twice.
    const now = new Date();
    const { count } = await this.prisma.newsletterCampaign.updateMany({
      where: { id, status: { in: ['DRAFT', 'SCHEDULED'] } },
      data: { status: 'SENDING', scheduledAt: now, startedAt: now },
    });
    if (!count) throw new ConflictException('This campaign is already sending or sent.');
    void this.sender.tick();
    return this.findOne(id);
  }

  /** Stop a scheduled (back to draft) or sending (cancelled) campaign. */
  async cancel(id: string) {
    const c = await this.findOne(id);
    if (c.status === 'SCHEDULED') {
      return this.prisma.newsletterCampaign.update({ where: { id }, data: { status: 'DRAFT' } });
    }
    if (c.status === 'SENDING') {
      return this.prisma.newsletterCampaign.update({ where: { id }, data: { status: 'CANCELLED', sentAt: new Date() } });
    }
    throw new ConflictException('Only scheduled or sending campaigns can be stopped.');
  }

  /** Send this campaign to one address, marked [TEST]. Nothing is recorded. */
  async testSend(id: string, to: string, staffName?: string | null) {
    const c = await this.findOne(id);
    const address = c.channel === 'EMAIL' ? (isEmail(to.trim()) ? to.trim().toLowerCase() : null) : normalizePhone(to);
    if (!address) throw new BadRequestException(c.channel === 'EMAIL' ? 'Enter a valid email address.' : 'Enter a valid WhatsApp number.');
    const res = await this.sender.deliver(
      { ...c, subject: `[TEST] ${c.subject}` },
      { id: 'test', name: staffName ?? 'Test', email: c.channel === 'EMAIL' ? address : null },
      address,
    );
    if (!res.ok) throw new BadRequestException(res.error ?? 'Send failed');
    return { ok: true, to: address };
  }

  /** How many subscribers a channel + tag filter reaches right now. */
  async audience(channel: CampaignChannel, tags: string[]) {
    const count = await this.prisma.newsletterSubscriber.count({ where: audienceWhere(channel, tags) });
    return { channel, tags, count };
  }

  async deliveries(id: string, page = 1, limit = 50) {
    await this.findOne(id);
    const take = Math.min(200, Math.max(1, limit));
    const [items, total, groups] = await Promise.all([
      this.prisma.newsletterDelivery.findMany({
        where: { campaignId: id },
        orderBy: [{ status: 'asc' }, { sentAt: 'desc' }],
        skip: (Math.max(1, page) - 1) * take,
        take,
        include: { subscriber: { select: { name: true } } },
      }),
      this.prisma.newsletterDelivery.count({ where: { campaignId: id } }),
      this.prisma.newsletterDelivery.groupBy({ by: ['status'], where: { campaignId: id }, _count: { _all: true } }),
    ]);
    const byStatus = Object.fromEntries(groups.map(g => [g.status, g._count._all]));
    return {
      items: items.map(d => ({
        id: d.id,
        name: d.subscriber.name,
        address: d.address,
        status: d.status,
        error: d.error,
        sentAt: d.sentAt,
      })),
      total,
      byStatus,
    };
  }

  channels() {
    return this.sender.channels();
  }

  async remove(id: string) {
    const c = await this.findOne(id);
    if (c.status === 'SENDING') throw new ConflictException('Stop the campaign before deleting it.');
    await this.prisma.newsletterCampaign.delete({ where: { id } });
    return { deleted: true, id };
  }

  async duplicate(id: string) {
    const orig = await this.findOne(id);
    return this.prisma.newsletterCampaign.create({
      data: {
        subject: `${orig.subject} (copy)`,
        previewText: orig.previewText,
        body: orig.body,
        status: 'DRAFT',
        scheduledAt: null,
        sentAt: null,
        recipientCount: 0,
        channel: orig.channel,
        audienceTags: orig.audienceTags,
        waTemplateName: orig.waTemplateName,
        waTemplateLang: orig.waTemplateLang,
        imageUrl: orig.imageUrl,
      },
    });
  }
}
