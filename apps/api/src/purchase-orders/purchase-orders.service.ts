import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PoStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePoDto } from './dto/create-po.dto';
import { UpdatePoDto } from './dto/update-po.dto';
import { PoFilterDto } from './dto/po-filter.dto';
import { ReceiveLinesDto } from './dto/receive-lines.dto';
import { planLineChanges } from './po-lines';

type LineInput = { qtyOrdered: number; unitCostIdr: number };

@Injectable()
export class PurchaseOrdersService {
  constructor(private prisma: PrismaService) {}

  private async nextPoNumber(): Promise<string> {
    const last = await this.prisma.purchaseOrder.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { poNumber: true },
    });
    const matched = last?.poNumber?.match(/PO-(\d+)/)?.[1];
    const next = matched ? parseInt(matched, 10) + 1 : 100;
    return `PO-${next}`;
  }

  private totals(lines: readonly LineInput[]) {
    const subtotalIdr = lines.reduce((s, l) => s + l.qtyOrdered * l.unitCostIdr, 0);
    return { subtotalIdr, taxIdr: 0, totalIdr: subtotalIdr };
  }

  async create(body: CreatePoDto) {
    const poNumber = await this.nextPoNumber();
    const linesInput = body.lines.map(l => ({
      description: l.description,
      releaseId: l.releaseId ?? null,
      qtyOrdered: l.qtyOrdered,
      qtyReceived: 0,
      unitCostIdr: l.unitCostIdr,
      totalIdr: l.qtyOrdered * l.unitCostIdr,
    }));
    const { subtotalIdr, taxIdr, totalIdr } = this.totals(body.lines);
    return this.prisma.purchaseOrder.create({
      data: {
        poNumber,
        supplierId: body.supplierId,
        supplierName: body.supplierName,
        etaAt: body.etaAt ? new Date(body.etaAt) : null,
        orderedAt: body.orderedAt ? new Date(body.orderedAt) : null,
        notes: body.notes,
        subtotalIdr,
        taxIdr,
        totalIdr,
        lines: { create: linesInput },
      },
      include: { lines: true },
    });
  }

  async findAll(f: PoFilterDto) {
    const page = Math.max(1, Number(f.page ?? 1));
    const limit = Math.min(100, Number(f.limit ?? 25));
    const where: Prisma.PurchaseOrderWhereInput = {};
    if (f.status) where.status = f.status as PoStatus;
    if (f.q) {
      where.OR = [
        { poNumber:     { contains: f.q, mode: 'insensitive' } },
        { supplierName: { contains: f.q, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { lines: true },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  /** KPI strip for the PO list: open = SENT + PARTIAL (DRAFT not yet ordered,
   *  RECEIVED/CANCELLED closed). Units come from the open POs' lines. */
  async summary(now = new Date()) {
    const open: Prisma.PurchaseOrderWhereInput = { status: { in: [PoStatus.SENT, PoStatus.PARTIAL] } };
    const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const [orders, units, partialCount, dueThisWeek, overdue] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.aggregate({ where: open, _count: { _all: true }, _sum: { totalIdr: true } }),
      this.prisma.purchaseOrderLine.aggregate({ where: { purchaseOrder: open }, _sum: { qtyOrdered: true, qtyReceived: true } }),
      this.prisma.purchaseOrder.count({ where: { status: PoStatus.PARTIAL } }),
      this.prisma.purchaseOrder.count({ where: { ...open, etaAt: { gte: now, lte: weekEnd } } }),
      this.prisma.purchaseOrder.count({ where: { ...open, etaAt: { lt: now } } }),
    ]);
    return {
      openCount: orders._count._all,
      partialCount,
      onOrderIdr: orders._sum.totalIdr ?? 0,
      unitsOrdered: units._sum.qtyOrdered ?? 0,
      unitsReceived: units._sum.qtyReceived ?? 0,
      dueThisWeek,
      overdueCount: overdue,
      weekEnd: weekEnd.toISOString(),
    };
  }

  async findOne(id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { lines: true },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  async update(id: string, body: UpdatePoDto) {
    return this.prisma.$transaction(tx => this.applyUpdate(tx, id, body));
  }

  private async applyUpdate(tx: Prisma.TransactionClient, id: string, body: UpdatePoDto) {
    const po = await this.lock(tx, id);
    const data: Prisma.PurchaseOrderUpdateInput = {};
    if (body.supplierId !== undefined) data.supplierId = body.supplierId;
    if (body.supplierName !== undefined) data.supplierName = body.supplierName;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.status !== undefined) {
      if (po.status === PoStatus.CANCELLED && body.status !== PoStatus.CANCELLED && body.status !== PoStatus.DRAFT) {
        throw new BadRequestException('Reopen a cancelled PO as a draft first.');
      }
      data.status = body.status as PoStatus;
    }
    if (body.etaAt !== undefined) data.etaAt = body.etaAt ? new Date(body.etaAt) : null;
    if (body.orderedAt !== undefined) data.orderedAt = body.orderedAt ? new Date(body.orderedAt) : null;

    if (body.lines) {
      if (po.status === PoStatus.CANCELLED && body.status !== PoStatus.DRAFT) {
        throw new BadRequestException('A cancelled PO cannot change. Reopen it first.');
      }
      // Lines are edited in place: received goods keep their line (see po-lines.ts).
      const plan = planLineChanges(po.lines, body.lines);
      if (!plan.ok) throw new BadRequestException(plan.error);
      if (plan.remove.length) await tx.purchaseOrderLine.deleteMany({ where: { id: { in: plan.remove }, purchaseOrderId: id } });
      for (const { id: lineId, ...fields } of plan.update) {
        await tx.purchaseOrderLine.update({ where: { id: lineId }, data: fields });
      }
      if (plan.create.length) {
        await tx.purchaseOrderLine.createMany({ data: plan.create.map(f => ({ ...f, purchaseOrderId: id, qtyReceived: 0 })) });
      }
      const lines = [
        ...plan.update.map(u => ({ ...u, qtyReceived: po.lines.find(l => l.id === u.id)?.qtyReceived ?? 0 })),
        ...plan.create.map(c => ({ ...c, qtyReceived: 0 })),
      ];
      Object.assign(data, this.totals(lines));
      // Ordering more of a delivered PO reopens it for receiving; trimming to what arrived closes it.
      if (po.status === PoStatus.RECEIVED || po.status === PoStatus.PARTIAL) {
        const anyReceived = lines.some(l => l.qtyReceived > 0);
        const allFull = lines.length > 0 && lines.every(l => l.qtyReceived >= l.qtyOrdered);
        data.status = allFull ? PoStatus.RECEIVED : anyReceived ? PoStatus.PARTIAL : PoStatus.SENT;
        data.receivedAt = allFull ? po.receivedAt ?? new Date() : null;
      }
    }

    return tx.purchaseOrder.update({
      where: { id },
      data,
      include: { lines: true },
    });
  }

  /** Delete a PO that never received goods (a mistake or an abandoned draft). */
  async remove(id: string) {
    return this.prisma.$transaction(async tx => {
      const po = await this.lock(tx, id);
      if (po.lines.some(l => l.qtyReceived > 0)) {
        throw new BadRequestException('Goods were received on this PO; cancel it instead of deleting.');
      }
      await tx.purchaseOrder.delete({ where: { id } });
      return { deleted: true };
    });
  }

  /** Update per-line qtyReceived (cumulative) and roll the header status forward:
   *  none → SENT, some → PARTIAL, all full → RECEIVED.
   *  Newly received units go into stock and set the release's cost; lowering a
   *  quantity (a correction) takes them out again. */
  async receive(id: string, body: ReceiveLinesDto) {
    return this.prisma.$transaction(async tx => {
      // Two people confirming the same delivery must not both add it.
      const po = await this.lock(tx, id);
      if (po.status === PoStatus.CANCELLED) throw new BadRequestException('Purchase order is cancelled');

      const received = new Map(body.lines.map(l => [l.id, l.qtyReceived]));
      for (const lineId of received.keys()) {
        if (!po.lines.some(l => l.id === lineId)) {
          throw new BadRequestException(`Line ${lineId} does not belong to this PO`);
        }
      }
      for (const l of body.lines) {
        const now = po.lines.find(x => x.id === l.id)?.qtyReceived;
        if (l.expectedReceived !== undefined && l.expectedReceived !== now) {
          throw new ConflictException('Someone else received goods on this PO in the meantime. Reopen it and try again.');
        }
      }

      const lines = po.lines.map(l => ({ ...l, before: l.qtyReceived, qtyReceived: received.get(l.id) ?? l.qtyReceived }));
      for (const l of lines) {
        const delta = l.qtyReceived - l.before;
        if (delta === 0) continue;
        await tx.purchaseOrderLine.update({ where: { id: l.id }, data: { qtyReceived: l.qtyReceived } });
        if (l.releaseId) await this.addStock(tx, l.releaseId, l.description, delta, l.unitCostIdr);
      }

      const allFull = lines.length > 0 && lines.every(l => l.qtyReceived >= l.qtyOrdered);
      const anyReceived = lines.some(l => l.qtyReceived > 0);
      const status: PoStatus = allFull ? PoStatus.RECEIVED : anyReceived ? PoStatus.PARTIAL : PoStatus.SENT;
      return tx.purchaseOrder.update({
        where: { id },
        data: { status, receivedAt: status === PoStatus.RECEIVED ? po.receivedAt ?? new Date() : null },
        include: { lines: true },
      });
    });
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  /** Cost follows the latest delivery, the same rule the import flow uses. */
  private async addStock(tx: Prisma.TransactionClient, releaseId: string, name: string, delta: number, unitCostIdr: number) {
    const { count } = await tx.release.updateMany({
      where: { id: releaseId, ...(delta < 0 ? { stock: { gte: -delta } } : {}) },
      data: {
        stock: { increment: delta },
        ...(delta > 0 && unitCostIdr > 0 ? { costIdr: unitCostIdr } : {}),
      },
    });
    if (count !== 1) throw new ConflictException(`Cannot take back ${-delta} of ${name}: they are no longer in stock.`);
  }

  async cancel(id: string) {
    await this.findOne(id);
    return this.prisma.purchaseOrder.update({
      where: { id },
      data: { status: PoStatus.CANCELLED },
      include: { lines: true },
    });
  }

  /** Seed DRAFT purchase orders from any DealPOS bill that doesn't yet have
   *  a mirror row (matched by sourceBillId). Returns count of new POs. */
  async syncFromDealpos() {
    const bills = await this.prisma.dpBill.findMany({ include: { lines: true } });
    let created = 0;
    for (const b of bills) {
      const already = await this.prisma.purchaseOrder.findUnique({ where: { sourceBillId: b.id } });
      if (already) continue;
      const linesInput = b.lines.map(l => {
        const qty = Number(l.quantity);
        const price = Number(l.price);
        return {
          description: l.name,
          releaseId: null,
          qtyOrdered: Math.round(qty),
          qtyReceived: 0,
          unitCostIdr: Math.round(price),
          totalIdr: Math.round(qty * price),
        };
      });
      const subtotalIdr = Math.round(Number(b.gross ?? b.amount ?? 0));
      const taxIdr = Math.round(Number(b.tax ?? 0));
      const totalIdr = Math.round(Number(b.amount ?? 0));
      await this.prisma.purchaseOrder.create({
        data: {
          poNumber: await this.nextPoNumber(),
          supplierName: b.supplierName ?? 'Unknown supplier',
          sourceBillId: b.id,
          orderedAt: b.date ?? null,
          subtotalIdr,
          taxIdr,
          totalIdr,
          lines: { create: linesInput },
        },
      });
      created++;
    }
    return { created };
  }
}
