import {
  BadGatewayException, BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy,
} from '@nestjs/common';
import { Prisma, WebOrderStatus } from '@prisma/client';
import { rememberCustomer } from '../ops/remember-customer';
import { PrismaService } from '../prisma/prisma.service';
import { XenditClient, XenditInvoice, XenditInvoiceEvent } from '../pos/xendit.client';
import { ShippingService } from '../shipping/shipping.service';
import { ShippingOption } from '../shipping/shipping.types';
import { validateVoucher } from '../vouchers/vouchers.validator';
import { CreateBackofficeOrderDto, CreateWebOrderDto, UpdateWebOrderDto, WebOrderFilterDto } from './dto/create-web-order.dto';
import { orderNumber, priceLines } from './web-order.pricing';
import {
  decideInvoiceAction, invoicePhone, orderReturnUrl, paymentWindowSec, publicPaymentState, webCheckoutEnabled,
} from './web-order.payment';

const PUBLIC_FIELDS = {
  number: true, status: true, customerName: true, fulfilment: true,
  subtotalIdr: true, discountIdr: true, shippingIdr: true, shippingLabel: true, totalIdr: true, voucherCode: true, createdAt: true,
  lines: { select: { releaseId: true, artist: true, title: true, format: true, unitPriceIdr: true, qty: true } },
} satisfies Prisma.WebOrderSelect;

type PlacedOrder = Prisma.WebOrderGetPayload<{ select: typeof PUBLIC_FIELDS }>;

/** What the storefront order page may see: no name, phone, email or address. */
const STATUS_FIELDS = {
  number: true, status: true, fulfilment: true,
  subtotalIdr: true, discountIdr: true, shippingIdr: true, shippingLabel: true, totalIdr: true, voucherCode: true, createdAt: true,
  paidAt: true, paymentExpiresAt: true, xenditExternalId: true, xenditInvoiceUrl: true,
  lines: PUBLIC_FIELDS.lines,
} satisfies Prisma.WebOrderSelect;

const ORDER_NUMBER = /^MF-\d{6}-[A-Z2-9]{5}$/;

const RECONCILE_EVERY_MS = 2 * 60_000;
/** Give the callback this long after the window closes before asking Xendit ourselves. */
const CALLBACK_GRACE_MS = 60_000;

@Injectable()
export class WebOrdersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WebOrdersService.name);
  private reconcileTimer?: NodeJS.Timeout;
  private reconciling = false;

  constructor(private prisma: PrismaService, private xendit: XenditClient, private shipping: ShippingService) {}

  onApplicationBootstrap() {
    this.reconcileTimer = setInterval(() => {
      this.reconcileOverdue().catch(err => this.logger.error(`Checking overdue orders failed: ${err instanceof Error ? err.message : err}`));
    }, RECONCILE_EVERY_MS);
    this.reconcileTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.reconcileTimer);
  }

  /** Orders past their payment window whose callback never came: ask Xendit and apply its answer.
   *  An order Xendit cannot answer for keeps its stock and is asked about again next time. */
  async reconcileOverdue() {
    if (this.reconciling || !this.xendit.configured) return;
    this.reconciling = true;
    try {
      const overdue = await this.prisma.webOrder.findMany({
        where: { status: 'PENDING', xenditInvoiceId: { not: null }, paymentExpiresAt: { lt: new Date(Date.now() - CALLBACK_GRACE_MS) } },
        select: { number: true, xenditInvoiceId: true },
        orderBy: { paymentExpiresAt: 'asc' },
      });
      for (const o of overdue) {
        try {
          await this.applyInvoiceState(o.xenditInvoiceId as string);
        } catch (err) {
          this.logger.error(`Checking overdue order ${o.number} failed: ${err instanceof Error ? err.message : err}`);
        }
      }
    } finally {
      this.reconciling = false;
    }
  }

  private async applyInvoiceState(invoiceId: string) {
    const ev = await this.xendit.getInvoice(invoiceId);
    if (ev) await this.handleInvoiceEvent(ev);
  }

  /** Public: place an order. Prices, stock, voucher and the delivery fee are all resolved server-side.
   *  With Xendit on, the order also gets an invoice and the reply carries `paymentUrl`. */
  async create(dto: CreateWebOrderDto) {
    const { shippingCode, ...rest } = dto;
    const shipping = await this.resolveShipping(dto);
    const order = await this.place({ ...rest, channel: 'Website', status: 'PENDING', shipping });
    if (!webCheckoutEnabled() || !this.xendit.configured || order.totalIdr <= 0) return order;
    // Delivery is paid online only once its price is known; until shipping is set up staff confirm it by hand, as before.
    if (dto.fulfilment === 'DELIVERY' && !shipping) return order;
    return this.startPayment(order, { name: dto.customerName, email: dto.email, phone: invoicePhone(dto.phone) });
  }

  /** The courier the shopper picked, priced again here. Null for pickup and while shipping is not set up. */
  private async resolveShipping(dto: CreateWebOrderDto): Promise<{ providerId: string; option: ShippingOption } | null> {
    if (dto.fulfilment !== 'DELIVERY' || !this.shipping.enabled) return null;
    const postalCode = dto.postalCode?.trim() ?? '';
    if (!/^\d{5}$/.test(postalCode)) throw new BadRequestException('Enter a 5-digit postal code for delivery.');
    if (!dto.shippingCode) throw new BadRequestException('Choose a courier for delivery.');
    return this.shipping.resolve(dto.shippingCode, postalCode, dto.lines);
  }

  /** Ask Xendit for an invoice. If that fails the order is cancelled (stock back) so nothing is left without a way to pay. */
  private async startPayment(order: PlacedOrder, customer: { name: string; email: string; phone: string }) {
    const windowSec = paymentWindowSec();
    const returnUrl = orderReturnUrl(process.env, order.number);
    let invoice: XenditInvoice;
    try {
      invoice = await this.xendit.createInvoice({
        externalId: order.number,
        amountIdr: order.totalIdr,
        description: `Medium Format order ${order.number}`,
        channel: 'ANY',
        durationSec: windowSec,
        customer,
        successUrl: returnUrl,
        failureUrl: returnUrl,
      });
    } catch (err) {
      this.logger.error(`Xendit invoice for ${order.number} failed: ${err instanceof Error ? err.message : err}`);
      await this.expire({ number: order.number });
      throw new BadGatewayException('Payment is unavailable right now. Nothing was charged and your cart is kept. Please try again in a moment.');
    }
    const paymentExpiresAt = invoice.expiresAt ?? new Date(Date.now() + windowSec * 1000);
    await this.prisma.webOrder.update({
      where: { number: order.number },
      data: { xenditExternalId: order.number, xenditInvoiceId: invoice.id, xenditInvoiceUrl: invoice.invoiceUrl, paymentExpiresAt },
    });
    return { ...order, paymentUrl: invoice.invoiceUrl, paymentExpiresAt };
  }

  /** Public: lets checkout say "Pay now" only when orders really are paid online. */
  checkoutOptions() {
    return {
      onlinePayment: webCheckoutEnabled() && this.xendit.configured,
      /** Delivery is priced and paid at checkout. Off = delivery fee is confirmed by staff. */
      shippingQuotes: this.shipping.enabled,
      paymentWindowMin: paymentWindowSec() / 60,
    };
  }

  /** Public: where an order stands, for the page the customer lands on after paying. */
  async findPublic(number: string) {
    if (!ORDER_NUMBER.test(number)) throw new NotFoundException('Order not found');
    const o = await this.prisma.webOrder.findUnique({ where: { number }, select: STATUS_FIELDS });
    if (!o) throw new NotFoundException('Order not found');
    const { xenditExternalId, xenditInvoiceUrl, paidAt, ...rest } = o;
    const paymentState = publicPaymentState({ status: o.status, xenditExternalId, paidAt, paymentExpiresAt: o.paymentExpiresAt }, new Date());
    return { ...rest, paymentState, ...(paymentState === 'AWAITING' && xenditInvoiceUrl ? { paymentUrl: xenditInvoiceUrl } : {}) };
  }

  /** A Xendit invoice event for a web order, from the callback or from asking Xendit. Idempotent; invoices that are not ours are ignored. */
  async handleInvoiceEvent(ev: XenditInvoiceEvent) {
    const found = await this.prisma.webOrder.findFirst({
      where: { OR: [{ xenditExternalId: ev.externalId }, { xenditInvoiceId: ev.invoiceId }, { number: ev.externalId }] },
      select: { id: true },
    });
    if (!found) return { handled: false };

    await this.prisma.$transaction(async tx => {
      // Decide on the locked row, so a staff change at the same moment cannot hide a payment.
      await tx.$queryRaw`SELECT id FROM "WebOrder" WHERE id = ${found.id} FOR UPDATE`;
      const order = await tx.webOrder.findUniqueOrThrow({ where: { id: found.id }, include: { lines: true } });
      const payment = { paidAt: ev.paidAt ?? new Date(), xenditInvoiceId: ev.invoiceId, xenditPaidMethod: ev.paidMethod };
      const save = (data: Prisma.WebOrderUpdateInput) => tx.webOrder.update({ where: { id: order.id }, data });

      switch (decideInvoiceAction(order, ev)) {
        case 'PAY':
          await save({ ...payment, status: 'PAID' });
          break;
        case 'EXPIRE':
          await save({ status: 'CANCELLED' });
          await this.returnReservation(tx, order);
          break;
        case 'PAID_AFTER_CANCEL':
          await save(payment);
          this.logger.warn(`Xendit paid ${order.number} after it was cancelled: stock was returned. Refund in Xendit or re-sell by hand.`);
          break;
        case 'PAID_TWICE':
          await save({ ...payment, paidTwice: true });
          this.logger.warn(`Xendit paid ${order.number} and staff also marked it paid by hand. Check whether the customer paid twice.`);
          break;
        case 'UNDERPAID':
          this.logger.warn(`Xendit paid ${ev.paidAmount} on ${order.number} but the total is ${order.totalIdr}; order left pending.`);
          break;
        case 'IGNORE':
          break;
      }
    });
    return { handled: true };
  }

  /** Cancel a still-pending order and give back its stock and voucher use. Does nothing if it already moved on. */
  private async expire(where: { number: string }) {
    await this.prisma.$transaction(async tx => {
      const order = await tx.webOrder.findUnique({ where, include: { lines: true } });
      if (!order) return;
      const { count } = await tx.webOrder.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      if (count === 1) await this.returnReservation(tx, order);
    });
  }

  private async returnReservation(tx: Prisma.TransactionClient, order: { voucherCode: string | null; lines: Array<{ releaseId: string; qty: number }> }) {
    for (const l of order.lines) {
      await tx.release.updateMany({ where: { id: l.releaseId }, data: { stock: { increment: l.qty } } });
    }
    if (order.voucherCode) {
      await tx.voucher.updateMany({ where: { code: order.voucherCode, usageCount: { gt: 0 } }, data: { usageCount: { decrement: 1 } } });
    }
  }

  /** Staff: enter an order taken elsewhere (WhatsApp, Instagram, phone, walk-in…).
   *  Same pricing, voucher and stock rules as checkout. Recorded in MF only —
   *  DealPOS is not written to. Paid orders start as PAID. */
  async createBackoffice(dto: CreateBackofficeOrderDto) {
    const order = await this.place({
      ...dto,
      email: dto.email || undefined,
      phone: dto.phone || undefined,
      status: dto.paid ? 'PAID' : 'PENDING',
      shipping: null,
    });
    return this.prisma.webOrder.findUniqueOrThrow({ where: { number: order.number }, include: { lines: true } });
  }

  private async place(dto: Omit<CreateWebOrderDto, 'email' | 'phone' | 'shippingCode'> & {
    email?: string; phone?: string; channel: string; status: WebOrderStatus;
    shipping: { providerId: string; option: ShippingOption } | null;
  }) {
    const shippingIdr = dto.shipping?.option.priceIdr ?? 0;
    const ids = [...new Set(dto.lines.map(l => l.releaseId))];
    return this.prisma.$transaction(async tx => {
      const releases = await tx.release.findMany({
        where: { id: { in: ids } },
        select: { id: true, artist: true, title: true, format: true, priceIdr: true, costIdr: true, stock: true },
      });
      const priced = priceLines(dto.lines, releases);
      if (!priced.ok) throw new ConflictException(priced.error);

      let discountIdr = 0;
      let voucherCode: string | null = null;
      const code = dto.voucherCode?.trim().toUpperCase();
      if (code) {
        const v = await tx.voucher.findUnique({ where: { code } });
        const res = v ? validateVoucher(v, priced.subtotalIdr) : null;
        if (!v || !res?.valid) throw new BadRequestException('Voucher code is not valid for this order.');
        discountIdr = res.discountIdr;
        voucherCode = code;
        await tx.voucher.update({ where: { code }, data: { usageCount: { increment: 1 } } });
      }

      // Reserve stock. The conditional update guards against a concurrent order.
      for (const l of priced.lines) {
        const { count } = await tx.release.updateMany({
          where: { id: l.id, stock: { gte: l.qty } },
          data: { stock: { decrement: l.qty } },
        });
        if (count !== 1) throw new ConflictException(`${l.artist} — ${l.title} just sold out.`);
      }

      await rememberCustomer(tx, { name: dto.customerName, email: dto.email, phone: dto.phone, channel: dto.channel });
      const delivery = dto.fulfilment === 'DELIVERY';
      return tx.webOrder.create({
        data: {
          number: orderNumber(new Date()),
          status: dto.status,
          channel: dto.channel.trim(),
          customerName: dto.customerName.trim(),
          email: dto.email?.trim().toLowerCase() || null,
          phone: dto.phone?.trim() || null,
          fulfilment: dto.fulfilment,
          address: delivery ? dto.address?.trim() : null,
          city: delivery ? dto.city?.trim() : null,
          postalCode: delivery ? dto.postalCode?.trim() || null : null,
          notes: dto.notes?.trim() || null,
          voucherCode,
          subtotalIdr: priced.subtotalIdr,
          discountIdr,
          shippingIdr,
          shippingProvider: dto.shipping?.providerId ?? null,
          shippingCode: dto.shipping?.option.code ?? null,
          shippingLabel: dto.shipping?.option.label ?? null,
          totalIdr: priced.subtotalIdr - discountIdr + shippingIdr,
          lines: {
            create: priced.lines.map(l => ({
              releaseId: l.id, artist: l.artist, title: l.title,
              format: l.format as Prisma.WebOrderLineCreateWithoutOrderInput['format'],
              unitPriceIdr: l.priceIdr, unitCostIdr: l.costIdr ?? null, qty: l.qty,
            })),
          },
        },
        select: PUBLIC_FIELDS,
      });
    });
  }

  async findAll(f: WebOrderFilterDto) {
    const page = f.page ?? 1;
    const limit = f.limit ?? 25;
    const where: Prisma.WebOrderWhereInput = {};
    if (f.status) where.status = f.status as WebOrderStatus;
    if (f.q?.trim()) {
      const q = f.q.trim();
      where.OR = [
        { number: { contains: q, mode: 'insensitive' } },
        { customerName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
      ];
    }
    const [data, total, pending] = await Promise.all([
      this.prisma.webOrder.findMany({
        where, include: { lines: true }, orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.webOrder.count({ where }),
      this.prisma.webOrder.count({ where: { status: 'PENDING' } }),
    ]);
    return { data, total, page, limit, pending };
  }

  /**
   * Admin: correct an order — contact, delivery address, channel, notes, the
   * date it was placed, unit prices, discount and delivery fee. Quantities stay
   * (they reserved stock). Totals are worked out again. While a Xendit invoice
   * is open the amount is fixed there, so money fields are refused until it is
   * paid or closed.
   */
  async update(id: string, dto: UpdateWebOrderDto) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "WebOrder" WHERE id = ${id} FOR UPDATE`;
      const order = await tx.webOrder.findUnique({ where: { id }, include: { lines: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === 'CANCELLED') throw new BadRequestException('A cancelled order cannot be edited.');

      const opt = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
      const data: Prisma.WebOrderUpdateInput = {
        customerName: dto.customerName?.trim() || undefined,
        email: dto.email === undefined ? undefined : dto.email.trim().toLowerCase() || null,
        phone: opt(dto.phone),
        channel: dto.channel?.trim() || undefined,
        fulfilment: dto.fulfilment,
        address: opt(dto.address),
        city: opt(dto.city),
        postalCode: opt(dto.postalCode),
        notes: opt(dto.notes),
      };
      if (dto.placedAt) {
        const at = new Date(dto.placedAt);
        if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 60_000) throw new BadRequestException('The order date is in the future.');
        data.createdAt = at;
      }
      if (dto.customerName?.trim()) {
        await rememberCustomer(tx, { name: dto.customerName, email: dto.email, phone: dto.phone, channel: dto.channel ?? order.channel });
      }

      const money = (dto.lines?.length ?? 0) > 0 || dto.discountIdr !== undefined || dto.shippingIdr !== undefined;
      if (money) {
        if (order.status === 'PENDING' && order.xenditInvoiceId && !order.paidAt) {
          throw new BadRequestException('This order has an open Xendit invoice for its current total. Cancel it, or wait until it is paid, before changing amounts.');
        }
        const price = new Map((dto.lines ?? []).map(l => [l.id, l.unitPriceIdr]));
        for (const lineId of price.keys()) {
          if (!order.lines.some(l => l.id === lineId)) throw new BadRequestException('A line does not belong to this order.');
        }
        for (const l of order.lines) {
          const next = price.get(l.id);
          if (next !== undefined && next !== l.unitPriceIdr) {
            await tx.webOrderLine.update({ where: { id: l.id }, data: { unitPriceIdr: next } });
          }
        }
        const subtotalIdr = order.lines.reduce((s, l) => s + (price.get(l.id) ?? l.unitPriceIdr) * l.qty, 0);
        const discountIdr = Math.min(subtotalIdr, dto.discountIdr ?? order.discountIdr);
        const shippingIdr = dto.shippingIdr ?? order.shippingIdr;
        Object.assign(data, { subtotalIdr, discountIdr, shippingIdr, totalIdr: subtotalIdr - discountIdr + shippingIdr });
      }
      return tx.webOrder.update({ where: { id }, data, include: { lines: true } });
    });
  }

  /** Staff: move an order along. Cancelling returns the reserved stock; it cannot be undone.
   *  Taking an unpaid order out of "awaiting payment" also closes its Xendit invoice, so it cannot be paid twice or after the fact. */
  async setStatus(id: string, status: WebOrderStatus) {
    const { updated, closeInvoice } = await this.prisma.$transaction(async tx => {
      // Cancelling twice at once must not return the stock twice.
      await tx.$queryRaw`SELECT id FROM "WebOrder" WHERE id = ${id} FOR UPDATE`;
      const order = await tx.webOrder.findUnique({ where: { id }, include: { lines: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status === status) return { updated: order, closeInvoice: null };
      if (order.status === 'CANCELLED') throw new BadRequestException('A cancelled order cannot be reopened.');
      if (status === 'CANCELLED') await this.returnReservation(tx, order);
      const updated = await tx.webOrder.update({ where: { id }, data: { status }, include: { lines: true } });
      const unpaidInvoice = order.status === 'PENDING' && !order.paidAt ? order.xenditInvoiceId : null;
      return { updated, closeInvoice: unpaidInvoice };
    });
    if (!closeInvoice || !this.xendit.configured) return updated;
    await this.xendit.expireInvoice(closeInvoice);
    // The shopper may have paid already with the callback lost, and nothing asks about this order again.
    await this.applyInvoiceState(closeInvoice);
    return this.prisma.webOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  }
}
