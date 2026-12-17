import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CampaignChannel, NewsletterSource, NewsletterSubscriber, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSubscriberDto, SyncCustomersDto } from './dto/create-subscriber.dto';
import { UpdateSubscriberDto } from './dto/update-subscriber.dto';
import { SubscriberFilterDto } from './dto/filter.dto';
import { isEmail, normalizePhone } from './sending/phone';

const CSV_HEADER = 'email,name,source,tags,subscribedAt,phone,emailOptIn,waOptIn';
const DAY_MS = 86_400_000;
const GROWTH_WINDOW_DAYS = 30;

const cleanEmail = (e: string | null | undefined) => {
  const v = (e ?? '').trim().toLowerCase();
  return isEmail(v) ? v : null;
};

const isUniqueClash = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'P2002';

/** Fields to merge into a subscriber found by email or phone. */
interface Incoming {
  email: string | null;
  phone: string | null;
  name?: string | null;
  tags?: string[];
  source: NewsletterSource;
  emailOptIn?: boolean;
  waOptIn?: boolean;
}

@Injectable()
export class SubscribersService {
  constructor(private prisma: PrismaService) {}

  async findAll(f: SubscriberFilterDto) {
    const page = Math.max(1, Number(f.page ?? 1));
    const limit = Math.min(200, Number(f.limit ?? 25));
    const where: Prisma.NewsletterSubscriberWhereInput = {};
    if (f.source) where.source = f.source as NewsletterSource;
    if (f.tag) where.tags = { has: f.tag };
    if (f.channel === 'email') Object.assign(where, { emailOptIn: true, email: { not: null } });
    if (f.channel === 'whatsapp') Object.assign(where, { waOptIn: true, phone: { not: null } });
    if (f.q) {
      const digits = f.q.replace(/\D/g, '');
      where.OR = [
        { email: { contains: f.q, mode: 'insensitive' } },
        { name: { contains: f.q, mode: 'insensitive' } },
        ...(digits.length >= 4 ? [{ phone: { contains: digits.replace(/^0/, '') } }] : []),
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.newsletterSubscriber.findMany({
        where,
        orderBy: { subscribedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.newsletterSubscriber.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  /** Dashboard KPIs: list size, monthly/30-day growth, per-source and per-channel counts. */
  async summary() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const windowStart = new Date(now.getTime() - GROWTH_WINDOW_DAYS * DAY_MS);
    const sub = this.prisma.newsletterSubscriber;
    const [total, active, newThisMonth, new30d, unsub30d, groups, emailReach, whatsappReach] = await Promise.all([
      sub.count(),
      sub.count({ where: { unsubscribedAt: null } }),
      sub.count({ where: { subscribedAt: { gte: monthStart } } }),
      sub.count({ where: { subscribedAt: { gte: windowStart } } }),
      sub.count({ where: { unsubscribedAt: { gte: windowStart } } }),
      sub.groupBy({ by: ['source'], _count: { _all: true } }),
      sub.count({ where: { unsubscribedAt: null, emailOptIn: true, email: { not: null } } }),
      sub.count({ where: { unsubscribedAt: null, waOptIn: true, phone: { not: null } } }),
    ]);
    const net30d = new30d - unsub30d;
    const activeBefore = active - net30d;
    return {
      total,
      active,
      unsubscribed: total - active,
      newThisMonth,
      new30d,
      unsub30d,
      net30d,
      growth30dPct: activeBefore > 0 ? (net30d / activeBefore) * 100 : null,
      emailReach,
      whatsappReach,
      bySource: groups
        .map(g => ({ source: g.source, count: g._count._all }))
        .sort((a, b) => b.count - a.count),
    };
  }

  async findOne(id: string) {
    const s = await this.prisma.newsletterSubscriber.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Subscriber not found');
    return s;
  }

  /**
   * Insert, or merge into the subscriber with the same email or phone. Opt-ins only
   * ever go up here (a re-subscribe), never down; tags are unioned.
   */
  private async merge(i: Incoming): Promise<NewsletterSubscriber> {
    if (!i.email && !i.phone) throw new BadRequestException('Enter an email address or a WhatsApp number.');
    const existing = await this.prisma.newsletterSubscriber.findFirst({
      where: { OR: [...(i.email ? [{ email: i.email }] : []), ...(i.phone ? [{ phone: i.phone }] : [])] },
    });
    const now = new Date();
    if (!existing) {
      return this.prisma.newsletterSubscriber.create({
        data: {
          email: i.email,
          phone: i.phone,
          name: i.name || null,
          source: i.source,
          tags: i.tags ?? [],
          emailOptIn: !!i.email && (i.emailOptIn ?? true),
          waOptIn: !!i.phone && !!i.waOptIn,
          waOptInAt: i.phone && i.waOptIn ? now : null,
        },
      });
    }
    const taken = async (where: Prisma.NewsletterSubscriberWhereInput) =>
      !!(await this.prisma.newsletterSubscriber.findFirst({ where: { ...where, NOT: { id: existing.id } } }));
    const email = i.email && !existing.email && !(await taken({ email: i.email })) ? i.email : undefined;
    const phone = i.phone && !existing.phone && !(await taken({ phone: i.phone })) ? i.phone : undefined;
    const hasEmail = !!(existing.email || email);
    const hasPhone = !!(existing.phone || phone);
    const emailOptIn = existing.emailOptIn || (hasEmail && (i.emailOptIn ?? true) && !!i.email);
    const waOptIn = existing.waOptIn || (hasPhone && !!i.waOptIn);
    return this.prisma.newsletterSubscriber.update({
      where: { id: existing.id },
      data: {
        email,
        phone,
        name: existing.name || i.name || undefined,
        tags: Array.from(new Set([...existing.tags, ...(i.tags ?? [])])),
        emailOptIn,
        waOptIn,
        waOptInAt: waOptIn && !existing.waOptIn ? now : undefined,
        unsubscribedAt: (emailOptIn && hasEmail) || waOptIn ? null : existing.unsubscribedAt,
      },
    });
  }

  create(body: CreateSubscriberDto) {
    const rawPhone = body.phone?.trim();
    const phone = normalizePhone(rawPhone);
    if (rawPhone && !phone) throw new BadRequestException('Enter a valid WhatsApp number.');
    return this.merge({
      email: cleanEmail(body.email),
      phone,
      name: body.name,
      tags: body.tags,
      source: (body.source ?? 'MANUAL') as NewsletterSource,
      emailOptIn: body.emailOptIn,
      waOptIn: body.waOptIn,
    });
  }

  async update(id: string, body: UpdateSubscriberDto) {
    const current = await this.findOne(id);
    const data: Prisma.NewsletterSubscriberUpdateInput = {};
    if (body.email !== undefined) data.email = cleanEmail(body.email);
    if (body.phone !== undefined) {
      const phone = normalizePhone(body.phone);
      if (body.phone && !phone) throw new BadRequestException('Enter a valid WhatsApp number.');
      data.phone = phone;
    }
    if (body.name !== undefined) data.name = body.name;
    if (body.source !== undefined) data.source = body.source as NewsletterSource;
    if (body.tags !== undefined) data.tags = body.tags;
    if (body.emailOptIn !== undefined) data.emailOptIn = body.emailOptIn;
    if (body.waOptIn !== undefined) {
      data.waOptIn = body.waOptIn;
      if (body.waOptIn && !current.waOptIn) data.waOptInAt = new Date();
    }
    const email = data.email !== undefined ? (data.email as string | null) : current.email;
    const phone = data.phone !== undefined ? (data.phone as string | null) : current.phone;
    if (!email && !phone) throw new BadRequestException('Keep an email address or a WhatsApp number.');
    const emailOn = (body.emailOptIn ?? current.emailOptIn) && !!email;
    const waOn = (body.waOptIn ?? current.waOptIn) && !!phone;
    if (body.emailOptIn !== undefined || body.waOptIn !== undefined) {
      data.unsubscribedAt = emailOn || waOn ? null : current.unsubscribedAt ?? new Date();
    }
    try {
      return await this.prisma.newsletterSubscriber.update({ where: { id }, data });
    } catch (e) {
      if (isUniqueClash(e)) throw new ConflictException('Another subscriber already has this email or number.');
      throw e;
    }
  }

  async unsubscribe(id: string) {
    await this.findOne(id);
    return this.prisma.newsletterSubscriber.update({
      where: { id },
      data: { unsubscribedAt: new Date(), emailOptIn: false, waOptIn: false },
    });
  }

  /** One channel off (unsubscribe link / STOP reply). Off everywhere ⇒ unsubscribedAt. */
  async optOut(id: string, channel: CampaignChannel): Promise<void> {
    const s = await this.prisma.newsletterSubscriber.findUnique({ where: { id } });
    if (!s) return;
    const emailOn = channel === 'EMAIL' ? false : s.emailOptIn && !!s.email;
    const waOn = channel === 'WHATSAPP' ? false : s.waOptIn && !!s.phone;
    await this.prisma.newsletterSubscriber.update({
      where: { id },
      data: {
        ...(channel === 'EMAIL' ? { emailOptIn: false } : { waOptIn: false }),
        unsubscribedAt: emailOn || waOn ? s.unsubscribedAt : s.unsubscribedAt ?? new Date(),
      },
    });
  }

  async whatsappOptOut(phone: string): Promise<number> {
    const s = await this.prisma.newsletterSubscriber.findUnique({ where: { phone } });
    if (!s || !s.waOptIn) return 0;
    await this.optOut(s.id, 'WHATSAPP');
    return 1;
  }

  /** A "START" reply is explicit consent: opt the number in, creating the subscriber if needed. */
  async whatsappOptIn(phone: string): Promise<number> {
    const s = await this.prisma.newsletterSubscriber.findUnique({ where: { phone } });
    if (s?.waOptIn && !s.unsubscribedAt) return 0;
    await this.merge({ email: null, phone, source: 'MANUAL', tags: ['whatsapp'], waOptIn: true, emailOptIn: false });
    return 1;
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.prisma.newsletterSubscriber.delete({ where: { id } });
    return { deleted: true, id };
  }

  /**
   * Bring every customer (back-office customers + DealPOS customers) onto the list.
   * Opt-ins are set only when staff confirm these customers agreed to marketing;
   * otherwise they are stored with both channels off and never messaged.
   */
  async syncCustomers(body: SyncCustomersDto): Promise<{ added: number; updated: number; skipped: number }> {
    const [profiles, dp] = await Promise.all([
      this.prisma.customerProfile.findMany({ select: { name: true, email: true, phone: true, segment: true } }),
      this.prisma.dpCustomer.findMany({ select: { name: true, email: true, mobile: true } }),
    ]);
    const people = [
      ...profiles.map(p => ({ name: p.name, email: p.email, phone: p.phone, tags: ['customer', ...(p.segment === 'WHOLESALE' ? ['wholesale'] : [])] })),
      ...dp.map(d => ({ name: d.name, email: d.email, phone: d.mobile, tags: ['customer', 'pos'] })),
    ];
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const p of people) {
      const email = cleanEmail(p.email);
      const phone = normalizePhone(p.phone);
      if (!email && !phone) { skipped++; continue; }
      const before = await this.prisma.newsletterSubscriber.count({
        where: { OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
      });
      try {
        await this.merge({ email, phone, name: p.name, tags: p.tags, source: 'IMPORT', emailOptIn: body.emailOptIn, waOptIn: body.waOptIn });
        if (before) updated++; else added++;
      } catch {
        skipped++;
      }
    }
    return { added, updated, skipped };
  }

  /** Parse a naive CSV and upsert each row. First line is the header.
   *  Columns by header name (email, name, tags, phone|whatsapp); without a header
   *  row match the original order email,name,tags. Tags are pipe-separated. */
  async importCsv(text: string, opts: { emailOptIn?: boolean; waOptIn?: boolean } = {}): Promise<{ added: number; skipped: number }> {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length <= 1) return { added: 0, skipped: 0 };
    const [header, ...rows] = lines;
    const cols = header.split(',').map(c => c.trim().toLowerCase());
    const at = (names: string[], fallback: number) => {
      const i = cols.findIndex(c => names.includes(c));
      return i >= 0 ? i : cols.some(c => ['email', 'name', 'tags', 'phone'].includes(c)) ? -1 : fallback;
    };
    const iEmail = at(['email', 'e-mail'], 0);
    const iName = at(['name', 'nama'], 1);
    const iTags = at(['tags', 'tag'], 2);
    const iPhone = at(['phone', 'whatsapp', 'wa', 'mobile', 'hp'], -1);
    let added = 0;
    let skipped = 0;
    for (const row of rows) {
      const c = row.split(',').map(v => v.trim().replace(/^"|"$/g, ''));
      const get = (i: number) => (i >= 0 ? c[i] ?? '' : '');
      const email = cleanEmail(get(iEmail));
      const phone = normalizePhone(get(iPhone));
      if (!email && !phone) { skipped++; continue; }
      const tags = get(iTags) ? get(iTags).split('|').map(t => t.trim()).filter(Boolean) : [];
      try {
        await this.merge({
          email,
          phone,
          name: get(iName) || undefined,
          tags,
          source: 'IMPORT',
          emailOptIn: opts.emailOptIn ?? true,
          waOptIn: opts.waOptIn ?? false,
        });
        added++;
      } catch {
        skipped++;
      }
    }
    return { added, skipped };
  }

  async exportCsv(): Promise<string> {
    const rows = await this.prisma.newsletterSubscriber.findMany({
      orderBy: { subscribedAt: 'desc' },
    });
    const escape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const body = rows
      .map(r =>
        [
          escape(r.email ?? ''),
          escape(r.name ?? ''),
          escape(r.source),
          escape((r.tags ?? []).join('|')),
          escape(r.subscribedAt.toISOString()),
          escape(r.phone ?? ''),
          String(r.emailOptIn),
          String(r.waOptIn),
        ].join(','),
      )
      .join('\n');
    return `${CSV_HEADER}\n${body}`;
  }
}
