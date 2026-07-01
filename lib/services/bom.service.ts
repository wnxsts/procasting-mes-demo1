import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/services/audit.service";
import type { ReserveLineInput } from "@/lib/services/stock.service";

/**
 * MODULE 6 (BOM) — Bill of Materials service.
 *
 * One BomLine = "1 unit of product P consumes qtyPerUnit of stock item S".
 * The BOM is the source of material norms that drives auto-reservation when an
 * order enters IN_WORK (stock.service.autoReserveOnOrderStart). Until this
 * existed the auto-reserve hook was a no-op; manual reservation was the only
 * path. Quantities are Prisma Decimal in the DB, Number() in the service.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

// ------------------------------- read -------------------------------

export interface BomLineRow {
  id: string;
  stockItemId: string;
  stockItemCode: string;
  stockItemName: string;
  unit: string;
  qtyPerUnit: number;
  note: string | null;
}

/**
 * BOM lines for a product, joined with the stock item code/name/unit, ordered
 * by stock-item code. Read-only — for the product BOM editor + API GET.
 */
export async function getBomForProduct(productId: string): Promise<BomLineRow[]> {
  const lines = await prisma.bomLine.findMany({
    where: { productId },
    orderBy: { stockItem: { code: "asc" } },
    include: {
      stockItem: { select: { code: true, name: true, unit: true } },
    },
  });
  return lines.map((l) => ({
    id: l.id,
    stockItemId: l.stockItemId,
    stockItemCode: l.stockItem.code,
    stockItemName: l.stockItem.name,
    unit: l.stockItem.unit,
    qtyPerUnit: Number(l.qtyPerUnit),
    note: l.note,
  }));
}

// ------------------------------- write -------------------------------

export interface SetBomLineInput {
  productId: string;
  stockItemId: string;
  qtyPerUnit: number;
  note?: string | null;
  actorId: string;
}

/**
 * Upsert a BOM line (unique per product+stockItem). qtyPerUnit must be > 0 —
 * a zero/negative norm is meaningless and would silently consume nothing.
 * [TECHNOLOGIST, ADMIN]
 */
export async function setBomLine(input: SetBomLineInput) {
  if (input.qtyPerUnit <= 0) {
    throw new BomError("INVALID_QTY", "Норма расхода должна быть больше нуля");
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.productCatalog.findUnique({
      where: { id: input.productId },
      select: { id: true },
    });
    if (!product) throw new BomError("PRODUCT_NOT_FOUND", "Изделие не найдено");

    const stockItem = await tx.stockItem.findUnique({
      where: { id: input.stockItemId },
      select: { id: true },
    });
    if (!stockItem) throw new BomError("ITEM_NOT_FOUND", "Позиция ТМЦ не найдена");

    const row = await tx.bomLine.upsert({
      where: {
        productId_stockItemId: {
          productId: input.productId,
          stockItemId: input.stockItemId,
        },
      },
      update: {
        qtyPerUnit: new Prisma.Decimal(input.qtyPerUnit),
        note: input.note ?? null,
      },
      create: {
        productId: input.productId,
        stockItemId: input.stockItemId,
        qtyPerUnit: new Prisma.Decimal(input.qtyPerUnit),
        note: input.note ?? null,
      },
    });

    await logAudit(tx, {
      actorId: input.actorId,
      action: "BOM_SET",
      entity: "BomLine",
      entityId: row.id,
      diff: {
        productId: input.productId,
        stockItemId: input.stockItemId,
        qtyPerUnit: input.qtyPerUnit,
      },
    });

    return row;
  });
}

/**
 * Delete a BOM line. Idempotent-ish: throws NOT_FOUND if it does not exist.
 * [TECHNOLOGIST, ADMIN]
 */
export async function deleteBomLine(lineId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.bomLine.findUnique({
      where: { id: lineId },
      select: { id: true, productId: true, stockItemId: true },
    });
    if (!existing) throw new BomError("LINE_NOT_FOUND", "Строка спецификации не найдена");

    await tx.bomLine.delete({ where: { id: lineId } });

    await logAudit(tx, {
      actorId,
      action: "BOM_DELETE",
      entity: "BomLine",
      entityId: lineId,
      diff: {
        productId: existing.productId,
        stockItemId: existing.stockItemId,
      },
    });

    return { id: lineId };
  });
}

// ------------------------------- derive reserve lines -------------------------------

/**
 * Derive the material reservation lines for an order from its items × their
 * product BOM. required(stockItem) = Σ over items of item.qty × bomLine.qtyPerUnit.
 *
 * Cancelled/scrapped items are excluded (they consume nothing). Runs against the
 * supplied db/tx so it can participate in the order-start transaction.
 * Returns [] when no item has a BOM (auto-reserve then a safe no-op).
 */
export async function deriveReserveLinesForOrder(
  db: Db,
  orderId: string,
): Promise<ReserveLineInput[]> {
  const items = await db.orderItem.findMany({
    where: {
      orderId,
      status: { notIn: ["CANCELLED", "SCRAPPED"] },
    },
    select: { qty: true, productId: true },
  });
  if (items.length === 0) return [];

  const productIds = [...new Set(items.map((i) => i.productId))];
  const bomLines = await db.bomLine.findMany({
    where: { productId: { in: productIds } },
    select: { productId: true, stockItemId: true, qtyPerUnit: true },
  });

  // product -> [{stockItemId, qtyPerUnit}]
  const bomByProduct = new Map<string, { stockItemId: string; qtyPerUnit: number }[]>();
  for (const bl of bomLines) {
    const arr = bomByProduct.get(bl.productId) ?? [];
    arr.push({ stockItemId: bl.stockItemId, qtyPerUnit: Number(bl.qtyPerUnit) });
    bomByProduct.set(bl.productId, arr);
  }

  // Aggregate required qty per stock item across all items.
  const required = new Map<string, number>();
  for (const item of items) {
    const lines = bomByProduct.get(item.productId);
    if (!lines) continue;
    for (const l of lines) {
      const prev = required.get(l.stockItemId) ?? 0;
      required.set(l.stockItemId, prev + item.qty * l.qtyPerUnit);
    }
  }

  return [...required.entries()].map(([stockItemId, qty]) => ({ stockItemId, qty }));
}

// ------------------------------- material readiness -------------------------------

export interface MaterialReadinessRow {
  stockItemId: string;
  code: string;
  name: string;
  unit: string;
  /** BOM norm × order qty. */
  required: number;
  /** Active reservations held for THIS order. */
  reserved: number;
  /** Free stock across all batches right now (received − issued − all active reservations). */
  available: number;
  /** Unmet need for this order = max(0, required − reserved). >0 ⇒ material deficit. */
  shortfall: number;
}

/**
 * Material readiness for an order: per stock item in its BOM, how much is
 * required vs reserved-for-this-order vs free in the warehouse, and the
 * resulting shortfall. Closes the visibility gap of auto-reservation — a
 * shortfall computed at IN_WORK is otherwise only in the audit log.
 *
 * prisma-only (no stock.service import) to avoid a circular module edge:
 * stock.service already imports deriveReserveLinesForOrder from here.
 */
export async function getOrderMaterialReadiness(
  orderId: string,
): Promise<MaterialReadinessRow[]> {
  const lines = await deriveReserveLinesForOrder(prisma, orderId);
  if (lines.length === 0) return [];
  const ids = lines.map((l) => l.stockItemId);

  const items = await prisma.stockItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, code: true, name: true, unit: true },
  });
  const meta = new Map(items.map((i) => [i.id, i]));

  // Reserved specifically for THIS order (join stock item via batch).
  const orderResv = await prisma.stockReservation.findMany({
    where: { orderId, releasedAt: null },
    select: { qty: true, batch: { select: { stockItemId: true } } },
  });
  const reservedByItem = new Map<string, number>();
  for (const r of orderResv) {
    const sid = r.batch.stockItemId;
    reservedByItem.set(sid, (reservedByItem.get(sid) ?? 0) + Number(r.qty));
  }

  // Free stock per item = Σ batches (received − issued − ALL active reservations).
  const batches = await prisma.stockBatch.findMany({
    where: { stockItemId: { in: ids } },
    select: {
      stockItemId: true,
      qtyReceived: true,
      qtyIssued: true,
      reservations: { where: { releasedAt: null }, select: { qty: true } },
    },
  });
  const availByItem = new Map<string, number>();
  for (const b of batches) {
    const resv = b.reservations.reduce((s, r) => s + Number(r.qty), 0);
    const avail = Number(b.qtyReceived) - Number(b.qtyIssued) - resv;
    availByItem.set(b.stockItemId, (availByItem.get(b.stockItemId) ?? 0) + avail);
  }

  return lines
    .map((l) => {
      const m = meta.get(l.stockItemId);
      const required = l.qty;
      const reserved = reservedByItem.get(l.stockItemId) ?? 0;
      return {
        stockItemId: l.stockItemId,
        code: m?.code ?? "—",
        name: m?.name ?? "—",
        unit: m?.unit ?? "",
        required,
        reserved,
        available: availByItem.get(l.stockItemId) ?? 0,
        shortfall: Math.max(0, required - reserved),
      };
    })
    .sort((a, b) => b.shortfall - a.shortfall || a.code.localeCompare(b.code));
}

// ------------------------------- errors -------------------------------

export class BomError extends Error {
  constructor(
    readonly code:
      | "INVALID_QTY"
      | "PRODUCT_NOT_FOUND"
      | "ITEM_NOT_FOUND"
      | "LINE_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "BomError";
  }
}
