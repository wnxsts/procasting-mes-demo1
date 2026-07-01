import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/services/audit.service";
import {
  recomputeItemStatus,
  recomputeOrderStatus,
} from "@/lib/services/order.service";

/**
 * MODULE 7 — Logistics / Shipments service.
 *
 * INV-6 (strict): an order item may only be shipped after it has passed QC
 * (status READY or PARTIALLY_SHIPPED) and never beyond its outstanding
 * quantity (qty − shippedQty). The check is performed UNDER a row lock
 * (SELECT ... FOR UPDATE on OrderItem) and re-read inside the same tx — so two
 * concurrent shipments can never over-ship the same item (lesson #94 TOCTOU,
 * and the central-shipment invariant lesson: enforce at the entry, not later).
 *
 * shippedQty is incremented inside the tx, then recomputeItemStatus +
 * recomputeOrderStatus run in the SAME tx so the order cascades to
 * PARTIALLY_SHIPPED / SHIPPED automatically.
 *
 * OrderItem qty / shippedQty are integers. unitPrice/amount are Prisma Decimal
 * and are converted to JS numbers (Number()) on the way out.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export class ShipmentError extends Error {
  constructor(
    readonly status: number,
    readonly code:
      | "ORDER_NOT_FOUND"
      | "NO_LINES"
      | "ITEM_NOT_IN_ORDER"
      | "ITEM_NOT_READY"
      | "SHIP_QTY_EXCEEDED"
      | "SHIPMENT_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "ShipmentError";
  }
}

// ------------------------------- eligibleItems -------------------------------

export interface EligibleItem {
  orderItemId: string;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  qty: number;
  shippedQty: number;
  available: number;
  unitPrice: number;
  status: string;
}

/**
 * Items of an order that can still be shipped: status READY or
 * PARTIALLY_SHIPPED with available = qty − shippedQty > 0. Read-only.
 */
export async function eligibleItems(orderId: string): Promise<EligibleItem[]> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true },
  });
  if (!order) {
    throw new ShipmentError(404, "ORDER_NOT_FOUND", "Заказ не найден");
  }

  const items = await prisma.orderItem.findMany({
    where: {
      orderId,
      status: { in: ["READY", "PARTIALLY_SHIPPED"] },
    },
    orderBy: { createdAt: "asc" },
    include: {
      product: { select: { code: true, name: true, unit: true } },
    },
  });

  return items
    .map((it) => {
      const available = it.qty - it.shippedQty;
      return {
        orderItemId: it.id,
        productId: it.productId,
        productCode: it.product.code,
        productName: it.product.name,
        unit: it.product.unit,
        qty: it.qty,
        shippedQty: it.shippedQty,
        available,
        unitPrice: Number(it.unitPrice),
        status: it.status,
      };
    })
    .filter((it) => it.available > 0);
}

// ------------------------------- createShipment -------------------------------

export interface CreateShipmentLine {
  orderItemId: string;
  qty: number;
}

export interface CreateShipmentInput {
  orderId: string;
  carrier?: string | null;
  shippedAt: Date;
  lines: CreateShipmentLine[];
  actorId: string;
}

/**
 * Generate a sequential unique shipment number `ОТГ-YYYY-NNNN` inside the tx.
 */
async function nextShipmentNumber(tx: Tx, year: number): Promise<string> {
  const prefix = `ОТГ-${year}-`;
  const last = await tx.shipment.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  let seq = 1;
  if (last) {
    const tail = last.number.slice(prefix.length);
    const parsed = Number.parseInt(tail, 10);
    if (Number.isFinite(parsed)) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

export async function createShipment(input: CreateShipmentInput) {
  // Collapse duplicate lines (same orderItemId) and drop non-positive qty.
  const merged = new Map<string, number>();
  input.lines.forEach((l) => {
    if (l.qty > 0) {
      merged.set(l.orderItemId, (merged.get(l.orderItemId) ?? 0) + l.qty);
    }
  });
  if (merged.size === 0) {
    throw new ShipmentError(400, "NO_LINES", "Не выбрано ни одной позиции");
  }

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      select: { id: true, counterpartyId: true },
    });
    if (!order) {
      throw new ShipmentError(404, "ORDER_NOT_FOUND", "Заказ не найден");
    }

    const orderItemIds = Array.from(merged.keys());

    // INV-6: lock the affected OrderItem rows FIRST, then read their state under
    // the lock so concurrent shipments serialise on these rows.
    await tx.$queryRaw`
      SELECT id FROM "OrderItem"
      WHERE id IN (${Prisma.join(orderItemIds)})
      FOR UPDATE
    `;

    const items = await tx.orderItem.findMany({
      where: { id: { in: orderItemIds }, orderId: input.orderId },
      select: { id: true, qty: true, shippedQty: true, status: true },
    });
    const byId = new Map(items.map((it) => [it.id, it]));

    // Validate every requested line under the lock.
    merged.forEach((qty, orderItemId) => {
      const item = byId.get(orderItemId);
      if (!item) {
        throw new ShipmentError(
          422,
          "ITEM_NOT_IN_ORDER",
          "Позиция не принадлежит заказу",
        );
      }
      if (item.status !== "READY" && item.status !== "PARTIALLY_SHIPPED") {
        throw new ShipmentError(
          409,
          "ITEM_NOT_READY",
          "Позиция не прошла ОТК",
        );
      }
      const available = item.qty - item.shippedQty;
      if (qty > available) {
        throw new ShipmentError(
          422,
          "SHIP_QTY_EXCEEDED",
          "Превышено доступное количество к отгрузке",
        );
      }
    });

    const year = input.shippedAt.getFullYear();
    const number = await nextShipmentNumber(tx, year);

    const shipment = await tx.shipment.create({
      data: {
        number,
        orderId: input.orderId,
        counterpartyId: order.counterpartyId,
        carrier: input.carrier ?? null,
        shippedAt: input.shippedAt,
        createdById: input.actorId,
        items: {
          create: Array.from(merged.entries()).map(([orderItemId, qty]) => ({
            orderItemId,
            qty,
          })),
        },
      },
      include: { items: true },
    });

    // Increment shippedQty + cascade status, all in the same tx.
    const affectedOrderIds = new Set<string>([input.orderId]);
    for (const [orderItemId, qty] of merged.entries()) {
      await tx.orderItem.update({
        where: { id: orderItemId },
        data: { shippedQty: { increment: qty } },
      });
      await recomputeItemStatus(tx, orderItemId);
    }
    for (const oid of affectedOrderIds) {
      await recomputeOrderStatus(tx, oid, input.actorId);
    }

    await logAudit(tx, {
      actorId: input.actorId,
      action: "SHIPMENT_CREATE",
      entity: "Shipment",
      entityId: shipment.id,
      diff: {
        number: shipment.number,
        orderId: input.orderId,
        carrier: input.carrier ?? null,
        lines: Array.from(merged.entries()).map(([orderItemId, qty]) => ({
          orderItemId,
          qty,
        })),
      },
    });

    return shipment;
  });
}

// ------------------------------- getShipment -------------------------------

export interface ShipmentDetailLine {
  id: string;
  orderItemId: string;
  productCode: string;
  productName: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface ShipmentDetail {
  id: string;
  number: string;
  carrier: string | null;
  shippedAt: Date;
  createdAt: Date;
  createdBy: string | null;
  order: { id: string; number: string; status: string };
  counterparty: {
    id: string;
    name: string;
    kind: string;
    bin: string | null;
    address: string | null;
    phone: string | null;
    contactPerson: string | null;
  };
  lines: ShipmentDetailLine[];
  total: number;
}

/**
 * Full shipment card with priced lines, order link, and counterparty
 * requisites (used by the printable waybill / act forms).
 */
export async function getShipment(id: string): Promise<ShipmentDetail | null> {
  const s = await prisma.shipment.findUnique({
    where: { id },
    include: {
      order: { select: { id: true, number: true, status: true } },
      counterparty: true,
      createdBy: { select: { fullName: true } },
      items: {
        include: {
          orderItem: {
            select: {
              id: true,
              unitPrice: true,
              product: { select: { code: true, name: true, unit: true } },
            },
          },
        },
      },
    },
  });
  if (!s) return null;

  let total = 0;
  const lines: ShipmentDetailLine[] = s.items.map((si) => {
    const unitPrice = Number(si.orderItem.unitPrice);
    const amount = unitPrice * si.qty;
    total += amount;
    return {
      id: si.id,
      orderItemId: si.orderItemId,
      productCode: si.orderItem.product.code,
      productName: si.orderItem.product.name,
      unit: si.orderItem.product.unit,
      qty: si.qty,
      unitPrice,
      amount,
    };
  });

  return {
    id: s.id,
    number: s.number,
    carrier: s.carrier,
    shippedAt: s.shippedAt,
    createdAt: s.createdAt,
    createdBy: s.createdBy?.fullName ?? null,
    order: s.order,
    counterparty: {
      id: s.counterparty.id,
      name: s.counterparty.name,
      kind: s.counterparty.kind,
      bin: s.counterparty.bin,
      address: s.counterparty.address,
      phone: s.counterparty.phone,
      contactPerson: s.counterparty.contactPerson,
    },
    lines,
    total,
  };
}

// ------------------------------- listShipments -------------------------------

export interface ShipmentListRow {
  id: string;
  number: string;
  shippedAt: Date;
  carrier: string | null;
  order: { id: string; number: string };
  counterparty: { id: string; name: string };
  itemCount: number;
  total: number;
}

export interface ListShipmentsInput {
  orderId?: string;
  counterpartyId?: string;
  page?: number;
}

const PAGE_SIZE = 20;

/**
 * Paged shipment history (newest first) — the reclamation / delivery log.
 * Optionally filtered by order or counterparty.
 */
export async function listShipments(
  input: ListShipmentsInput,
): Promise<{ data: ShipmentListRow[]; total: number }> {
  const page = Math.max(1, input.page ?? 1);

  const where: Prisma.ShipmentWhereInput = {};
  if (input.orderId) where.orderId = input.orderId;
  if (input.counterpartyId) where.counterpartyId = input.counterpartyId;

  const [rows, total] = await Promise.all([
    prisma.shipment.findMany({
      where,
      orderBy: { shippedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        order: { select: { id: true, number: true } },
        counterparty: { select: { id: true, name: true } },
        items: {
          select: {
            qty: true,
            orderItem: { select: { unitPrice: true } },
          },
        },
      },
    }),
    prisma.shipment.count({ where }),
  ]);

  const data: ShipmentListRow[] = rows.map((s) => {
    let lineTotal = 0;
    for (const si of s.items) {
      lineTotal += Number(si.orderItem.unitPrice) * si.qty;
    }
    return {
      id: s.id,
      number: s.number,
      shippedAt: s.shippedAt,
      carrier: s.carrier,
      order: s.order,
      counterparty: s.counterparty,
      itemCount: s.items.length,
      total: lineTotal,
    };
  });

  return { data, total };
}

export type { Db };
