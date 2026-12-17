import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Injectable, Logger,
  NotFoundException, NotImplementedException,
} from '@nestjs/common';
import { Prisma, PosSaleStatus } from '@prisma/client';
import { isMarketplaceMethod } from '../ops/dealpos-channels';
import { BUYER_NAME_MESSAGE } from '../ops/dto/not-marketplace-name';
import { rememberCustomer } from '../ops/remember-customer';
import { PrismaService } from '../prisma/prisma.service';
import { validateVoucher } from '../vouchers/vouchers.validator';
import { priceLines } from '../web-orders/web-order.pricing';
import { ConsignmentReportDto, CreatePosSaleDto, PosSaleFilterDto, UpdatePosSaleDto } from './dto/create-pos-sale.dto';
import { applyPriceOverrides, checkSoldAt, posSaleNumber, saleTotals } from './pos-sale.pricing';
import { LocationStockService } from '../locations/location-stock.service';
import { XenditClient, XenditInvoiceEvent } from './xendit.client';

const SALE_INCLUDE = { lines: true, payments: { orderBy: { createdAt: 'asc' } } } satisfies Prisma.PosSaleInclude;

/** Only an admin may sell below/above the shelf price or book a sale on an earlier date. */
export const POS_OVERRIDE_ROLE = 'ADMIN';

@Injectable()
export class PosSalesService {
  private readonly logger = new Logger(PosSalesService.name);

  constructor(private prisma: PrismaService, private xendit: XenditClient, private stock: LocationStockService) {}

  /**
   * Record a till sale in the MF database. Prices, voucher, discount and PPN are
   * resolved server-side; stock is taken at once (for Xendit it is held until the
   * invoice is paid or expires). Cash, EDC and DealPOS methods are PAID on create;
   * Xendit starts PENDING and is settled by the invoice webhook.
   */
  async create(dto: CreatePosSaleDto, cashierId: string | null, opts: { noTax?: boolean; soldAt?: Date; actorRole?: string } = {}) {
    const p = dto.payment;
    const priceOverride = dto.lines.some(l => l.unitPriceIdr != null);
    const soldAt = dto.soldAt ? new Date(dto.soldAt) : opts.soldAt;
    if ((priceOverride || dto.soldAt) && opts.actorRole !== POS_OVERRIDE_ROLE) {
      throw new ForbiddenException('Only an admin can change prices or the sale date.');
    }
    if (soldAt) {
      const bad = checkSoldAt(soldAt);
      if (bad) throw new BadRequestException(bad);
      if (p.method === 'XENDIT') throw new BadRequestException('A back-dated sale cannot be paid through Xendit. Record how it was paid (cash, EDC or another method).');
    }
    // Money from a marketplace balance means the buyer ordered there: record who it was.
    // Consignment reports (noTax) carry the partner's name as the method, and no buyer.
    if (!opts.noTax && p.method === 'OTHER' && isMarketplaceMethod(p.otherMethodName) && !dto.customer?.name?.trim()) {
      throw new BadRequestException(BUYER_NAME_MESSAGE);
    }
    const locationId = dto.locationId ?? null;
    if (locationId && !(await this.prisma.location.findUnique({ where: { id: locationId } }))) {
      throw new BadRequestException('Unknown sale location.');
    }
    if (p.method === 'XENDIT' && !this.xendit.configured) {
      throw new NotImplementedException('Xendit is not configured yet (XENDIT_SECRET_KEY, XENDIT_CALLBACK_TOKEN).');
    }

    const sale = await this.prisma.$transaction(async tx => {
      const ids = [...new Set(dto.lines.map(l => l.releaseId))];
      const releases = await tx.release.findMany({
        where: { id: { in: ids } },
        select: { id: true, artist: true, title: true, format: true, priceIdr: true, costIdr: true, stock: true },
      });
      const shelf = priceLines(dto.lines, releases);
      if (!shelf.ok) throw new ConflictException(shelf.error);
      const priced = applyPriceOverrides(shelf.lines, dto.lines);

      let voucherCode: string | null = null;
      let voucherDiscount: number | null = null;
      const code = dto.voucherCode?.trim().toUpperCase();
      if (code) {
        const v = await tx.voucher.findUnique({ where: { code } });
        const res = v ? validateVoucher(v, priced.subtotalIdr) : null;
        if (!v || !res?.valid) throw new BadRequestException('Voucher code is not valid for this sale.');
        voucherCode = code;
        voucherDiscount = res.discountIdr;
        await tx.voucher.update({ where: { code }, data: { usageCount: { increment: 1 } } });
      }
      const base = saleTotals(priced.subtotalIdr, voucherCode ? null : dto.discount, voucherDiscount);
      // A consignment report records the partner's retail sales: no PPN is added on top.
      const totals = opts.noTax ? { ...base, taxIdr: 0, totalIdr: base.subtotalIdr - base.discountIdr } : base;

      if (p.method === 'CASH' && (p.tenderedIdr ?? 0) < totals.totalIdr) {
        throw new BadRequestException('Cash tendered is less than the total.');
      }

      // Take the units from the sale's location (null = each item's home); this
      // locks the releases and refuses more than that location holds.
      await this.stock.take(tx, locationId, priced.lines.map(l => ({ releaseId: l.id, qty: l.qty })));
      for (const l of priced.lines) {
        const { count } = await tx.release.updateMany({
          where: { id: l.id, stock: { gte: l.qty } },
          data: { stock: { decrement: l.qty } },
        });
        if (count !== 1) throw new ConflictException(`${l.artist} — ${l.title} just sold out.`);
      }

      await rememberCustomer(tx, { ...dto.customer, channel: 'POS' });
      const now = soldAt ?? new Date();
      const paidNow = p.method !== 'XENDIT';
      const number = posSaleNumber(now);
      return tx.posSale.create({
        data: {
          number,
          ...(soldAt ? { createdAt: soldAt } : {}),
          status: paidNow ? 'PAID' : 'PENDING',
          cashierId,
          locationId,
          customerName: dto.customer?.name?.trim() || null,
          customerPhone: dto.customer?.phone?.trim() || null,
          customerEmail: dto.customer?.email?.trim().toLowerCase() || null,
          discountKind: voucherCode ? null : dto.discount?.kind ?? null,
          discountValue: voucherCode ? null : dto.discount?.value ?? null,
          voucherCode,
          ...totals,
          paidAt: paidNow ? now : null,
          lines: {
            create: priced.lines.map(l => ({
              releaseId: l.id, artist: l.artist, title: l.title,
              format: l.format as Prisma.PosSaleLineCreateWithoutSaleInput['format'],
              unitPriceIdr: l.priceIdr, unitCostIdr: l.costIdr ?? null, qty: l.qty,
            })),
          },
          payments: {
            create: {
              method: p.method,
              status: paidNow ? 'PAID' : 'PENDING',
              amountIdr: totals.totalIdr,
              paidAt: paidNow ? now : null,
              ...(p.method === 'CASH' ? { tenderedIdr: p.tenderedIdr, changeIdr: (p.tenderedIdr ?? 0) - totals.totalIdr } : {}),
              ...(p.method === 'EDC' ? {
                edcBank: p.edcBank, edcApprovalCode: p.approvalCode, edcRrn: p.rrn || null,
                cardLast4: p.cardLast4 || null, cardScheme: p.cardScheme || null,
              } : {}),
              ...(p.method === 'XENDIT' ? { xenditExternalId: number, xenditChannel: p.channel } : {}),
              ...(p.method === 'OTHER' ? { otherMethodName: p.otherMethodName } : {}),
            },
          },
        },
        include: SALE_INCLUDE,
      });
    });

    if (p.method !== 'XENDIT') return sale;

    // Outside the transaction: never hold DB locks across an HTTP call.
    const payment = sale.payments[0];
    try {
      const inv = await this.xendit.createInvoice({
        externalId: sale.number,
        amountIdr: sale.totalIdr,
        description: `Medium Format ${sale.number}`,
        channel: p.channel!,
        ewallet: p.ewallet,
        customer: { name: sale.customerName, email: sale.customerEmail, phone: sale.customerPhone },
      });
      await this.prisma.posPayment.update({
        where: { id: payment.id },
        data: { xenditInvoiceId: inv.id, xenditInvoiceUrl: inv.invoiceUrl, expiresAt: inv.expiresAt },
      });
    } catch (err) {
      this.logger.error(`Xendit invoice for ${sale.number} failed: ${err instanceof Error ? err.message : err}`);
      await this.release(sale.id, 'VOIDED');
      throw new BadGatewayException('Xendit did not create the payment. The sale was cancelled; try again or use another method.');
    }
    return this.findOne(sale.id);
  }

  async findOne(id: string) {
    const sale = await this.prisma.posSale.findUnique({ where: { id }, include: SALE_INCLUDE });
    if (!sale) throw new NotFoundException('Sale not found');
    return sale;
  }

  async findAll(f: PosSaleFilterDto) {
    const page = f.page ?? 1;
    const limit = f.limit ?? 25;
    const where: Prisma.PosSaleWhereInput = {};
    if (f.status) where.status = f.status as PosSaleStatus;
    if (f.q?.trim()) {
      const q = f.q.trim();
      where.OR = [
        { number: { contains: q, mode: 'insensitive' } },
        { customerName: { contains: q, mode: 'insensitive' } },
        { customerPhone: { contains: q } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.posSale.findMany({ where, include: SALE_INCLUDE, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.posSale.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  /**
   * Record what a consignment partner (or an event without a till) sold: a PAID
   * sale at that location, at retail price, without PPN on top. Stock comes off
   * that location.
   */
  async consignmentReport(dto: ConsignmentReportDto, cashierId: string | null, actorRole?: string) {
    const loc = await this.prisma.location.findUnique({ where: { id: dto.locationId } });
    if (!loc) throw new NotFoundException('Location not found');
    const soldAt = dto.soldAt ? new Date(dto.soldAt) : undefined;
    if (soldAt && soldAt.getTime() > Date.now() + 60_000) throw new BadRequestException('The sale date is in the future.');
    return this.create({
      lines: dto.lines,
      locationId: loc.id,
      payment: { method: 'OTHER', otherMethodName: `Sales report · ${loc.name}` },
    } as CreatePosSaleDto, cashierId, { noTax: true, soldAt, actorRole });
  }

  /**
   * Admin: correct a recorded sale. Customer details, the sale date, unit prices
   * and the order discount; quantities stay as rung up (they moved stock). The
   * totals are worked out again and the payment follows them, so a sale paid
   * through Xendit keeps its amounts (the money is fixed there).
   */
  async update(id: string, dto: UpdatePosSaleDto) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "PosSale" WHERE id = ${id} FOR UPDATE`;
      const sale = await tx.posSale.findUnique({ where: { id }, include: SALE_INCLUDE });
      if (!sale) throw new NotFoundException('Sale not found');
      if (sale.status === 'VOIDED' || sale.status === 'EXPIRED') throw new BadRequestException('A voided sale cannot be edited.');

      const data: Prisma.PosSaleUpdateInput = {};
      if (dto.customer) {
        const c = dto.customer;
        const clearsName = c.name !== undefined && !c.name.trim() && Boolean(sale.customerName);
        if (clearsName && sale.payments.some(p => isMarketplaceMethod(p.otherMethodName))) {
          throw new BadRequestException(BUYER_NAME_MESSAGE);
        }
        if (c.name !== undefined) data.customerName = c.name.trim() || null;
        if (c.phone !== undefined) data.customerPhone = c.phone.trim() || null;
        if (c.email !== undefined) data.customerEmail = c.email.trim().toLowerCase() || null;
        if (c.name?.trim()) await rememberCustomer(tx, { name: c.name, phone: c.phone, email: c.email, channel: 'POS' });
      }
      if (dto.soldAt) {
        const at = new Date(dto.soldAt);
        const bad = checkSoldAt(at);
        if (bad) throw new BadRequestException(bad);
        data.createdAt = at;
        if (sale.paidAt) data.paidAt = at;
        await tx.posPayment.updateMany({ where: { saleId: id, status: 'PAID' }, data: { paidAt: at } });
      }

      const money = (dto.lines?.length ?? 0) > 0 || dto.discountIdr !== undefined;
      if (money) {
        if (sale.payments.some(p => p.method === 'XENDIT')) {
          throw new BadRequestException('This sale was paid through Xendit: its amounts cannot change. Void it and ring it up again.');
        }
        const price = new Map((dto.lines ?? []).map(l => [l.id, l.unitPriceIdr]));
        for (const lineId of price.keys()) {
          if (!sale.lines.some(l => l.id === lineId)) throw new BadRequestException('A line does not belong to this sale.');
        }
        for (const l of sale.lines) {
          const next = price.get(l.id);
          if (next !== undefined && next !== l.unitPriceIdr) {
            await tx.posSaleLine.update({ where: { id: l.id }, data: { unitPriceIdr: next } });
          }
        }
        const subtotalIdr = sale.lines.reduce((s, l) => s + (price.get(l.id) ?? l.unitPriceIdr) * l.qty, 0);
        const discount = dto.discountIdr !== undefined
          ? { kind: 'FIXED_IDR' as const, value: dto.discountIdr }
          : sale.voucherCode
            ? null
            : sale.discountKind ? { kind: sale.discountKind, value: sale.discountValue ?? 0 } : null;
        const voucherIdr = dto.discountIdr === undefined && sale.voucherCode ? sale.discountIdr : null;
        const totals = saleTotals(subtotalIdr, discount, voucherIdr);
        Object.assign(data, totals);
        if (dto.discountIdr !== undefined) {
          data.discountKind = dto.discountIdr > 0 ? 'FIXED_IDR' : null;
          data.discountValue = dto.discountIdr > 0 ? dto.discountIdr : null;
        }
        // One payment carries the whole sale; keep it equal to the new total.
        const paid = sale.payments.filter(p => p.status === 'PAID' || p.status === 'PENDING');
        if (paid.length === 1) {
          const p = paid[0];
          await tx.posPayment.update({
            where: { id: p.id },
            data: {
              amountIdr: totals.totalIdr,
              ...(p.method === 'CASH' && p.tenderedIdr != null
                ? { tenderedIdr: Math.max(p.tenderedIdr, totals.totalIdr), changeIdr: Math.max(p.tenderedIdr, totals.totalIdr) - totals.totalIdr }
                : {}),
            },
          });
        }
      }
      return tx.posSale.update({ where: { id }, data, include: SALE_INCLUDE });
    });
  }

  /** Staff: cancel a sale and return its stock. A Xendit payment already received must be refunded in Xendit first. */
  async void(id: string) {
    const sale = await this.findOne(id);
    if (sale.status === 'VOIDED' || sale.status === 'EXPIRED') return sale;
    const paidOnline = sale.payments.some(p => p.method === 'XENDIT' && p.status === 'PAID');
    if (paidOnline) throw new BadRequestException('This sale was paid through Xendit. Refund it in the Xendit dashboard first.');
    const pendingInvoice = sale.payments.find(p => p.method === 'XENDIT' && p.status === 'PENDING' && p.xenditInvoiceId);
    const voided = await this.release(id, 'VOIDED');
    if (pendingInvoice?.xenditInvoiceId) await this.xendit.expireInvoice(pendingInvoice.xenditInvoiceId);
    return voided;
  }

  /** Xendit invoice webhook. Idempotent; unknown invoices are ignored. */
  async handleInvoiceEvent(ev: XenditInvoiceEvent) {
    const payment = await this.prisma.posPayment.findFirst({
      where: { OR: [{ xenditExternalId: ev.externalId }, { xenditInvoiceId: ev.invoiceId }] },
      include: { sale: true },
    });
    if (!payment) return { handled: false };

    if (ev.status === 'PAID' && payment.status !== 'PAID') {
      const paidAt = ev.paidAt ?? new Date();
      await this.prisma.$transaction(async tx => {
        await tx.posPayment.update({
          where: { id: payment.id },
          data: { status: 'PAID', paidAt, xenditInvoiceId: ev.invoiceId, xenditPaidMethod: ev.paidMethod },
        });
        if (payment.sale.status === 'PENDING') {
          await tx.posSale.update({ where: { id: payment.saleId }, data: { status: 'PAID', paidAt } });
        }
      });
      if (payment.sale.status !== 'PENDING') {
        // Paid after the sale was voided/expired: money arrived but stock was returned.
        this.logger.warn(`Xendit paid ${payment.sale.number} after it was ${payment.sale.status}; refund or re-sell manually.`);
      }
    } else if (ev.status === 'EXPIRED' && payment.status === 'PENDING' && payment.sale.status === 'PENDING') {
      await this.release(payment.saleId, 'EXPIRED');
    }
    return { handled: true };
  }

  /** End a sale (VOIDED / EXPIRED): return stock and close its open payments, once. */
  private async release(id: string, status: 'VOIDED' | 'EXPIRED') {
    return this.prisma.$transaction(async tx => {
      const { count } = await tx.posSale.updateMany({
        where: { id, status: { in: ['PENDING', 'PAID'] } },
        data: { status },
      });
      if (count === 1) {
        const lines = await tx.posSaleLine.findMany({ where: { saleId: id } });
        const sale = await tx.posSale.findUniqueOrThrow({ where: { id }, select: { locationId: true } });
        await this.stock.put(tx, sale.locationId, lines.map(l => ({ releaseId: l.releaseId, qty: l.qty })));
        for (const l of lines) {
          await tx.release.updateMany({ where: { id: l.releaseId }, data: { stock: { increment: l.qty } } });
        }
        await tx.posPayment.updateMany({
          where: { saleId: id, status: { in: ['PENDING', 'PAID'] } },
          data: { status: status === 'EXPIRED' ? 'EXPIRED' : 'VOIDED' },
        });
      }
      return tx.posSale.findUniqueOrThrow({ where: { id }, include: SALE_INCLUDE });
    });
  }
}
