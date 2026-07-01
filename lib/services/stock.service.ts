import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/services/audit.service";
import { deriveReserveLinesForOrder } from "@/lib/services/bom.service";

/**
 * MODULE 6 — Warehouse / Stock service.
 *
 * Race-safety is the core risk of this module. Reservation and issue both
 * lock the affected batch rows with SELECT ... FOR UPDATE inside the same
 * transaction BEFORE recomputing availability (lesson #94 TOCTOU, #90 race) —
 * so two concurrent callers can never over-allocate the same batch.
 *
 * Quantities are Prisma Decimal in the DB. The service converts them to JS
 * numbers (Number()) for arithmetic and returns numbers to the caller. KZ ERP
 * stock granularity (kg / шт) keeps values well inside Number precision.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

// ------------------------------- availability -------------------------------

/**
 * available(batch) = qtyReceived − Σ(active reservations) − qtyIssued.
 * Active reservation = releasedAt IS NULL. Computed in the service (never a
 * stored column) so it is always consistent with the ledger.
 */
export async function batchAvailable(db: Db, batchId: string): Promise<number> {
  const batch = await db.stockBatch.findUniqueOrThrow({
    where: { id: batchId },
    select: { qtyReceived: true, qtyIssued: true },
  });
  const reservedAgg = await db.stockReservation.aggregate({
    where: { batchId, releasedAt: null },
    _sum: { qty: true },
  });
  const reserved = Number(reservedAgg._sum.qty ?? 0);
  return Number(batch.qtyReceived) - reserved - Number(batch.qtyIssued);
}

// ------------------------------- receiveStock -------------------------------

export interface ReceiveStockInput {
  stockItemId: string;
  batchNo: string;
  certNo?: string | null;
  qtyReceived: number;
  receivedAt: Date;
  actorId: string;
}

/**
 * Receive (приход) a new batch for a stock item + ledger move RECEIPT. [WAREHOUSE, ADMIN]
 */
export async function receiveStock(input: ReceiveStockInput) {
  if (input.qtyReceived <= 0) {
    throw new StockError("INVALID_QTY", "Количество прихода должно быть больше нуля");
  }

  return prisma.$transaction(async (tx) => {
    const item = await tx.stockItem.findUnique({
      where: { id: input.stockItemId },
      select: { id: true },
    });
    if (!item) {
      throw new StockError("ITEM_NOT_FOUND", "Позиция ТМЦ не найдена");
    }

    const batch = await tx.stockBatch.create({
      data: {
        stockItemId: input.stockItemId,
        batchNo: input.batchNo,
        certNo: input.certNo ?? null,
        qtyReceived: new Prisma.Decimal(input.qtyReceived),
        receivedAt: input.receivedAt,
      },
    });

    await tx.stockMove.create({
      data: {
        batchId: batch.id,
        kind: "RECEIPT",
        qty: new Prisma.Decimal(input.qtyReceived),
        createdById: input.actorId,
      },
    });

    await logAudit(tx, {
      actorId: input.actorId,
      action: "STOCK_RECEIPT",
      entity: "StockBatch",
      entityId: batch.id,
      diff: {
        stockItemId: input.stockItemId,
        batchNo: input.batchNo,
        certNo: input.certNo ?? null,
        qtyReceived: input.qtyReceived,
      },
    });

    return batch;
  });
}

// ------------------------------- reserveForOrder -------------------------------

export interface ReserveLineInput {
  /** Stock item to reserve material from. */
  stockItemId: string;
  /** Quantity required for this order. */
  qty: number;
}

export interface ShortfallLine {
  stockItemId: string;
  required: number;
  reserved: number;
  shortfall: number;
}

export interface ReserveResult {
  reservationIds: string[];
  shortfalls: ShortfallLine[];
}

/**
 * Reserve material for an order, FIFO over batches (receivedAt ASC), each batch
 * locked with SELECT ... FOR UPDATE so availability is read under the lock.
 *
 * Does NOT hard-fail when stock is insufficient: it reserves whatever is
 * available and returns the per-line shortfall so the caller can surface a
 * deficit without blocking the order (production-deficit visibility).
 *
 * MUST be called inside an existing transaction (tx) — the caller owns the
 * transaction boundary (e.g. order.transitionOrder runs it in the SAME tx).
 *
 * Lines: explicit {stockItemId, qty} pairs. There is no BOM in this slice, so
 * the caller supplies the required quantities (manual reserve endpoint / UI).
 */
export async function reserveForOrder(
  tx: Tx,
  orderId: string,
  lines: ReserveLineInput[],
  actorId: string,
): Promise<ReserveResult> {
  const reservationIds: string[] = [];
  const shortfalls: ShortfallLine[] = [];

  for (const line of lines) {
    if (line.qty <= 0) continue;

    // Lock all batches of this stock item that still hold stock, oldest first.
    // FOR UPDATE serialises concurrent reservers on the same item's rows.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "StockBatch"
      WHERE "stockItemId" = ${line.stockItemId}
      ORDER BY "receivedAt" ASC, "createdAt" ASC
      FOR UPDATE
    `;

    let remaining = line.qty;
    let reservedForLine = 0;

    for (const { id: batchId } of locked) {
      if (remaining <= 0) break;
      const avail = await batchAvailable(tx, batchId);
      if (avail <= 0) continue;

      const take = Math.min(avail, remaining);

      const reservation = await tx.stockReservation.create({
        data: {
          batchId,
          orderId,
          qty: new Prisma.Decimal(take),
        },
      });
      reservationIds.push(reservation.id);

      await tx.stockMove.create({
        data: {
          batchId,
          kind: "RESERVE",
          qty: new Prisma.Decimal(take),
          orderId,
          createdById: actorId,
        },
      });

      remaining -= take;
      reservedForLine += take;
    }

    if (remaining > 0) {
      shortfalls.push({
        stockItemId: line.stockItemId,
        required: line.qty,
        reserved: reservedForLine,
        shortfall: remaining,
      });
    }
  }

  await logAudit(tx, {
    actorId,
    action: "STOCK_RESERVE",
    entity: "Order",
    entityId: orderId,
    diff: {
      lines: lines.map((l) => ({ stockItemId: l.stockItemId, qty: l.qty })),
      reservationCount: reservationIds.length,
      shortfalls: shortfalls.map((s) => ({
        stockItemId: s.stockItemId,
        required: s.required,
        reserved: s.reserved,
        shortfall: s.shortfall,
      })),
    },
  });

  return { reservationIds, shortfalls };
}

/**
 * Auto-reserve hook for the order lifecycle (called from transitionOrder when an
 * order enters IN_WORK). Derives material requirements from each item's product
 * BOM (Σ qty × qtyPerUnit per stock item) and reserves them FIFO in the SAME tx.
 *
 * NEVER blocks the transition: insufficient stock surfaces as reservation
 * shortfalls (production-deficit visibility), not an error. A product with no
 * BOM yields no lines — a safe no-op, exactly as before BOM existed.
 *
 * Idempotent: if the order already holds ANY active reservation (e.g. it was
 * reserved manually, or re-enters IN_WORK after ON_HOLD), this skips entirely so
 * material is never double-reserved. Releasing/cancelling clears that guard.
 */
export async function autoReserveOnOrderStart(
  tx: Tx,
  orderId: string,
  actorId: string,
): Promise<void> {
  // Idempotency guard: any active reservation on this order → already reserved.
  const existing = await tx.stockReservation.count({
    where: { orderId, releasedAt: null },
  });
  if (existing > 0) return;

  const lines = await deriveReserveLinesForOrder(tx, orderId);
  if (lines.length === 0) return; // no BOM for any item — safe no-op

  await reserveForOrder(tx, orderId, lines, actorId);
}

// ------------------------------- issueFIFO -------------------------------

export interface IssueFifoInput {
  stockItemId: string;
  qty: number;
  taskId?: string | null;
  orderId?: string | null;
  actorId: string;
}

export interface IssueResult {
  issued: number;
  moves: { batchId: string; qty: number }[];
}

/**
 * Issue (списание) material to a production task, FIFO across batches under
 * SELECT ... FOR UPDATE. Partially consumes several batches in ONE transaction
 * until qty is covered; updates qtyIssued + ledger move ISSUE. [WAREHOUSE, ADMIN]
 *
 * Hard-fails (INSUFFICIENT_STOCK) if total available cannot cover qty — issuing
 * is a physical consumption and must not silently under-issue.
 */
export async function issueFIFO(input: IssueFifoInput): Promise<IssueResult> {
  if (input.qty <= 0) {
    throw new StockError("INVALID_QTY", "Количество списания должно быть больше нуля");
  }

  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "StockBatch"
      WHERE "stockItemId" = ${input.stockItemId}
      ORDER BY "receivedAt" ASC, "createdAt" ASC
      FOR UPDATE
    `;

    // Plan the consumption under the lock before mutating anything.
    let remaining = input.qty;
    const plan: { batchId: string; take: number }[] = [];
    for (const { id: batchId } of locked) {
      if (remaining <= 0) break;
      const avail = await batchAvailable(tx, batchId);
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      plan.push({ batchId, take });
      remaining -= take;
    }

    if (remaining > 0) {
      throw new StockError(
        "INSUFFICIENT_STOCK",
        `Недостаточно остатка: не хватает ${remaining}`,
      );
    }

    const moves: { batchId: string; qty: number }[] = [];
    for (const { batchId, take } of plan) {
      await tx.stockBatch.update({
        where: { id: batchId },
        data: { qtyIssued: { increment: new Prisma.Decimal(take) } },
      });
      await tx.stockMove.create({
        data: {
          batchId,
          kind: "ISSUE",
          qty: new Prisma.Decimal(take),
          orderId: input.orderId ?? null,
          taskId: input.taskId ?? null,
          createdById: input.actorId,
        },
      });
      moves.push({ batchId, qty: take });
    }

    await logAudit(tx, {
      actorId: input.actorId,
      action: "STOCK_ISSUE",
      entity: "StockItem",
      entityId: input.stockItemId,
      diff: {
        stockItemId: input.stockItemId,
        qty: input.qty,
        taskId: input.taskId ?? null,
        orderId: input.orderId ?? null,
        moves: moves.map((m) => ({ batchId: m.batchId, qty: m.qty })),
      },
    });

    return { issued: input.qty, moves };
  });
}

// ------------------------------- releaseReservation -------------------------------

/**
 * Release an active reservation (releasedAt = now) + ledger move RELEASE.
 * Idempotent: releasing an already-released reservation is a no-op. [WAREHOUSE, ADMIN]
 */
export async function releaseReservation(reservationId: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    // Lock the reservation row first to avoid double-release races.
    const locked = await tx.$queryRaw<{ id: string; released: boolean }[]>`
      SELECT id, ("releasedAt" IS NOT NULL) AS released
      FROM "StockReservation" WHERE id = ${reservationId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new StockError("RESERVATION_NOT_FOUND", "Резерв не найден");
    }
    if (locked[0].released) {
      // Already released — return the current row, no new move.
      return tx.stockReservation.findUniqueOrThrow({ where: { id: reservationId } });
    }

    const reservation = await tx.stockReservation.findUniqueOrThrow({
      where: { id: reservationId },
      select: { id: true, batchId: true, orderId: true, qty: true },
    });

    const updated = await tx.stockReservation.update({
      where: { id: reservationId },
      data: { releasedAt: new Date() },
    });

    await tx.stockMove.create({
      data: {
        batchId: reservation.batchId,
        kind: "RELEASE",
        qty: reservation.qty,
        orderId: reservation.orderId,
        createdById: actorId,
      },
    });

    await logAudit(tx, {
      actorId,
      action: "STOCK_RELEASE",
      entity: "StockReservation",
      entityId: reservationId,
      diff: {
        batchId: reservation.batchId,
        orderId: reservation.orderId,
        qty: Number(reservation.qty),
      },
    });

    return updated;
  });
}

// ------------------------------- lowStockAlerts -------------------------------

export interface LowStockAlert {
  stockItemId: string;
  code: string;
  name: string;
  unit: string;
  available: number;
  minQty: number;
}

/**
 * Stock items whose Σ available across all batches is below minQty (and minQty
 * is set > 0). Drives the purchasing alert. [WAREHOUSE, DIRECTOR, ADMIN]
 */
export async function lowStockAlerts(): Promise<LowStockAlert[]> {
  const items = await prisma.stockItem.findMany({
    select: {
      id: true,
      code: true,
      name: true,
      unit: true,
      minQty: true,
      batches: { select: { id: true } },
    },
  });

  const alerts: LowStockAlert[] = [];
  for (const item of items) {
    const minQty = Number(item.minQty);
    if (minQty <= 0) continue;
    let available = 0;
    for (const b of item.batches) {
      available += await batchAvailable(prisma, b.id);
    }
    if (available < minQty) {
      alerts.push({
        stockItemId: item.id,
        code: item.code,
        name: item.name,
        unit: item.unit,
        available,
        minQty,
      });
    }
  }
  return alerts;
}

// ------------------------------- list + detail helpers -------------------------------

export interface StockItemListRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  minQty: number;
  available: number;
  belowMin: boolean;
  batchCount: number;
}

/**
 * List all stock items with Σ available + below-minimum flag. Read-only summary
 * for the stock list page.
 */
export async function listStockItems(query?: string): Promise<StockItemListRow[]> {
  const items = await prisma.stockItem.findMany({
    where: query
      ? {
          OR: [
            { code: { contains: query, mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      unit: true,
      minQty: true,
      batches: { select: { id: true } },
    },
  });

  const rows: StockItemListRow[] = [];
  for (const item of items) {
    let available = 0;
    for (const b of item.batches) {
      available += await batchAvailable(prisma, b.id);
    }
    const minQty = Number(item.minQty);
    rows.push({
      id: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit,
      minQty,
      available,
      belowMin: minQty > 0 && available < minQty,
      batchCount: item.batches.length,
    });
  }
  return rows;
}

export interface BatchDetailRow {
  id: string;
  batchNo: string;
  certNo: string | null;
  qtyReceived: number;
  qtyReserved: number;
  qtyIssued: number;
  available: number;
  receivedAt: Date;
}

export interface ReservationDetailRow {
  id: string;
  batchId: string;
  batchNo: string;
  orderId: string;
  orderNumber: string | null;
  qty: number;
  createdAt: Date;
}

export interface MoveDetailRow {
  id: string;
  batchId: string;
  batchNo: string;
  kind: string;
  qty: number;
  orderId: string | null;
  taskId: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export interface StockItemDetail {
  id: string;
  code: string;
  name: string;
  unit: string;
  minQty: number;
  available: number;
  belowMin: boolean;
  batches: BatchDetailRow[];
  reservations: ReservationDetailRow[];
  moves: MoveDetailRow[];
}

/**
 * Full stock-item card: batches (FIFO order) with per-batch received/reserved/
 * issued/available, active reservations, and the move ledger.
 */
export async function getStockItemDetail(
  itemId: string,
): Promise<StockItemDetail | null> {
  const item = await prisma.stockItem.findUnique({
    where: { id: itemId },
    select: { id: true, code: true, name: true, unit: true, minQty: true },
  });
  if (!item) return null;

  const batches = await prisma.stockBatch.findMany({
    where: { stockItemId: itemId },
    orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
    include: {
      reservations: {
        where: { releasedAt: null },
        select: { qty: true },
      },
    },
  });

  let totalAvailable = 0;
  const batchRows: BatchDetailRow[] = batches.map((b) => {
    const reserved = b.reservations.reduce((s, r) => s + Number(r.qty), 0);
    const available = Number(b.qtyReceived) - reserved - Number(b.qtyIssued);
    totalAvailable += available;
    return {
      id: b.id,
      batchNo: b.batchNo,
      certNo: b.certNo,
      qtyReceived: Number(b.qtyReceived),
      qtyReserved: reserved,
      qtyIssued: Number(b.qtyIssued),
      available,
      receivedAt: b.receivedAt,
    };
  });

  const batchIds = batches.map((b) => b.id);

  const reservations = batchIds.length
    ? await prisma.stockReservation.findMany({
        where: { batchId: { in: batchIds }, releasedAt: null },
        orderBy: { createdAt: "desc" },
        include: {
          batch: { select: { batchNo: true } },
          order: { select: { number: true } },
        },
      })
    : [];

  const moves = batchIds.length
    ? await prisma.stockMove.findMany({
        where: { batchId: { in: batchIds } },
        orderBy: { createdAt: "desc" },
        take: 200,
        include: {
          batch: { select: { batchNo: true } },
          createdBy: { select: { fullName: true } },
        },
      })
    : [];

  const minQty = Number(item.minQty);

  return {
    id: item.id,
    code: item.code,
    name: item.name,
    unit: item.unit,
    minQty,
    available: totalAvailable,
    belowMin: minQty > 0 && totalAvailable < minQty,
    batches: batchRows,
    reservations: reservations.map((r) => ({
      id: r.id,
      batchId: r.batchId,
      batchNo: r.batch.batchNo,
      orderId: r.orderId,
      orderNumber: r.order?.number ?? null,
      qty: Number(r.qty),
      createdAt: r.createdAt,
    })),
    moves: moves.map((m) => ({
      id: m.id,
      batchId: m.batchId,
      batchNo: m.batch.batchNo,
      kind: m.kind,
      qty: Number(m.qty),
      orderId: m.orderId,
      taskId: m.taskId,
      createdBy: m.createdBy?.fullName ?? null,
      createdAt: m.createdAt,
    })),
  };
}

// ------------------------------- createStockItem -------------------------------

export interface CreateStockItemInput {
  code: string;
  name: string;
  unit?: string;
  minQty?: number;
  actorId: string;
}

export async function createStockItem(input: CreateStockItemInput) {
  const existing = await prisma.stockItem.findUnique({
    where: { code: input.code },
    select: { id: true },
  });
  if (existing) {
    throw new StockError("CODE_TAKEN", "Позиция с таким кодом уже существует");
  }

  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.stockItem.create({
      data: {
        code: input.code,
        name: input.name,
        unit: input.unit ?? "кг",
        minQty: new Prisma.Decimal(input.minQty ?? 0),
      },
    });
    await logAudit(tx, {
      actorId: input.actorId,
      action: "STOCK_ITEM_CREATE",
      entity: "StockItem",
      entityId: created.id,
      diff: { code: created.code, name: created.name },
    });
    return created;
  });

  return item;
}

// ------------------------------- errors -------------------------------

export class StockError extends Error {
  constructor(
    readonly code:
      | "INVALID_QTY"
      | "ITEM_NOT_FOUND"
      | "CODE_TAKEN"
      | "INSUFFICIENT_STOCK"
      | "RESERVATION_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "StockError";
  }
}

export type { Db };
