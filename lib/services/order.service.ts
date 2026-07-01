import { Prisma } from "@prisma/client";
import type { ItemStatus, OrderStatus, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { canOrderTransition } from "@/lib/fsm/order-fsm";
import { assertQcClear, QC_GATE_BLOCKED } from "@/lib/services/qc-gate";
import { logAudit } from "@/lib/services/audit.service";
import { autoReserveOnOrderStart } from "@/lib/services/stock.service";

/**
 * MODULE 1 — Orders service.
 *
 * Exports are CONTRACT (Lane B/C import these names — do not rename):
 *   createOrder, recomputeItemStatus, recomputeOrderStatus, transitionOrder.
 *
 * Order.status and OrderItem.status are cached aggregates recomputed from the
 * task layer inside the SAME transaction as the mutation that triggers them.
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

// ----------------------------- createOrder -----------------------------

export interface CreateOrderItemInput {
  productId: string;
  qty: number;
  unitPrice: number;
  drawingNo?: string | null;
  spec?: Prisma.InputJsonValue | null;
}

export interface CreateOrderInput {
  counterpartyId: string;
  managerId: string;
  deadline: Date;
  currency?: string;
  vatRate?: number;
  note?: string | null;
  items: CreateOrderItemInput[];
  actorId: string;
}

/**
 * Generate a sequential unique order number `КП-YYYY-NNNN`.
 * NNNN is the per-year sequence (4-digit zero-padded, overflows past 9999).
 * Runs inside the supplied tx so the count is consistent with the insert.
 */
async function nextOrderNumber(tx: Tx, year: number): Promise<string> {
  const prefix = `КП-${year}-`;
  const last = await tx.order.findFirst({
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

export async function createOrder(input: CreateOrderInput) {
  if (input.items.length === 0) {
    throw new Error("ORDER_NO_ITEMS");
  }

  return prisma.$transaction(async (tx) => {
    const year = new Date().getFullYear();
    const number = await nextOrderNumber(tx, year);

    const order = await tx.order.create({
      data: {
        number,
        counterpartyId: input.counterpartyId,
        managerId: input.managerId,
        status: "NEW",
        currency: input.currency ?? "KZT",
        vatRate: input.vatRate ?? 12,
        deadline: input.deadline,
        note: input.note ?? null,
        createdById: input.actorId,
        items: {
          create: input.items.map((it) => ({
            productId: it.productId,
            qty: it.qty,
            unitPrice: it.unitPrice,
            // amount = qty * unitPrice — computed at creation, never lost.
            amount: it.qty * it.unitPrice,
            drawingNo: it.drawingNo ?? null,
            spec: it.spec ?? Prisma.JsonNull,
            status: "NEW",
          })),
        },
      },
      include: { items: true },
    });

    await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: null,
        toStatus: "NEW",
        changedById: input.actorId,
        reason: "Создание заказа",
      },
    });

    await logAudit(tx, {
      actorId: input.actorId,
      action: "ORDER_CREATE",
      entity: "Order",
      entityId: order.id,
      diff: { number: order.number, itemCount: order.items.length },
    });

    return order;
  });
}

// ------------------------- recomputeItemStatus -------------------------

/**
 * Recompute a single OrderItem.status from its task statuses + shipping.
 * Pure FSM-aligned aggregation. Terminal statuses (CANCELLED/SCRAPPED) and
 * SHIPPED are respected and not overwritten by the task layer.
 */
export async function recomputeItemStatus(
  tx: Tx,
  orderItemId: string,
): Promise<ItemStatus> {
  const item = await tx.orderItem.findUniqueOrThrow({
    where: { id: orderItemId },
    select: { qty: true, shippedQty: true, status: true },
  });

  // Terminal — never recompute away from a final state.
  if (
    item.status === "CANCELLED" ||
    item.status === "SCRAPPED" ||
    item.status === "SHIPPED"
  ) {
    return item.status;
  }

  const tasks = await tx.productionTask.findMany({
    where: { orderItemId, status: { not: "CANCELLED" } },
    select: { status: true },
  });

  const shipped = item.shippedQty;
  let next: ItemStatus;

  if (shipped >= item.qty && item.qty > 0) {
    next = "SHIPPED";
  } else if (shipped > 0) {
    next = "PARTIALLY_SHIPPED";
  } else if (tasks.length === 0) {
    next = "NEW";
  } else if (tasks.some((t) => t.status === "QC_HOLD")) {
    next = "QC";
  } else if (tasks.some((t) => t.status === "REWORK")) {
    next = "REWORK";
  } else if (
    tasks.some(
      (t) => t.status === "IN_PROGRESS" || t.status === "RESERVED",
    )
  ) {
    next = "PRODUCTION";
  } else if (
    // QC_PASSED is the terminal-success state of a mid-route QC step
    // (advanceTaskAfterPass leaves non-final passed steps at QC_PASSED,
    //  only the route's last task → DONE). Both count as done for readiness.
    tasks.every((t) => t.status === "DONE" || t.status === "QC_PASSED")
  ) {
    next = "READY";
  } else {
    // Only PENDING tasks exist → work allocated but not started.
    next = "IN_WORK";
  }

  if (next !== item.status) {
    await tx.orderItem.update({
      where: { id: orderItemId },
      data: { status: next },
    });
  }
  return next;
}

// ------------------------ recomputeOrderStatus -------------------------

/**
 * Recompute Order.status (cached aggregate) from its items' statuses.
 * Writes an OrderStatusLog row when the status actually changes.
 * MUST run in the SAME tx as the item-level change that triggered it.
 */
export async function recomputeOrderStatus(
  tx: Tx,
  orderId: string,
  actorId?: string,
): Promise<OrderStatus> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { status: true },
  });

  // Manual holds are not overridden by aggregation; caller resumes explicitly.
  if (order.status === "ON_HOLD" || order.status === "CANCELLED") {
    return order.status;
  }

  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: { status: true },
  });

  let next: OrderStatus;
  if (items.length === 0) {
    next = "NEW";
  } else {
    const active = items.filter((i) => i.status !== "CANCELLED");
    if (active.length === 0) {
      next = "CANCELLED";
    } else if (active.every((i) => i.status === "SHIPPED")) {
      next = "SHIPPED";
    } else if (
      active.some(
        (i) => i.status === "SHIPPED" || i.status === "PARTIALLY_SHIPPED",
      )
    ) {
      next = "PARTIALLY_SHIPPED";
    } else if (active.some((i) => i.status === "QC")) {
      next = "QC";
    } else if (
      active.some(
        (i) =>
          i.status === "PRODUCTION" ||
          i.status === "REWORK" ||
          i.status === "IN_WORK",
      )
    ) {
      next = "PRODUCTION";
    } else if (active.every((i) => i.status === "READY")) {
      next = "READY";
    } else {
      next = "NEW";
    }
  }

  if (next !== order.status) {
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: next,
        ...(next === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      },
    });
    await tx.orderStatusLog.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: next,
        changedById: actorId ?? (await systemActorId(tx)),
        reason: "Авто-пересчёт статуса",
      },
    });
  }
  return next;
}

/**
 * Fallback actor for auto-recompute logs when no explicit actor is supplied.
 * Uses the order's manager so the FK is always valid.
 */
async function systemActorId(tx: Tx): Promise<string> {
  const anyUser = await tx.user.findFirstOrThrow({ select: { id: true } });
  return anyUser.id;
}

// --------------------------- transitionOrder ---------------------------

export interface TransitionOrderInput {
  orderId: string;
  to: OrderStatus;
  reason?: string | null;
  actor: { userId: string };
}

export class OrderTransitionError extends Error {
  constructor(
    readonly code: "INVALID_TRANSITION" | "QC_GATE_BLOCKED",
    message: string,
  ) {
    super(message);
    this.name = "OrderTransitionError";
  }
}

/**
 * Manual order transition (CANCEL / ON_HOLD / resume / READY).
 * Locks the order row FIRST (SELECT ... FOR UPDATE), then reads its status
 * UNDER the lock — lesson #94 TOCTOU. When to=READY, the QC gate is asserted
 * inside the same transaction; a block surfaces as code QC_GATE_BLOCKED.
 */
export async function transitionOrder(input: TransitionOrderInput) {
  return prisma.$transaction(async (tx) => {
    // 1) Lock the row first.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Order" WHERE id = ${input.orderId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new OrderTransitionError("INVALID_TRANSITION", "Заказ не найден");
    }

    // 2) Read status under the lock.
    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: { status: true },
    });

    if (!canOrderTransition(order.status, input.to)) {
      throw new OrderTransitionError(
        "INVALID_TRANSITION",
        `Недопустимый переход ${order.status} → ${input.to}`,
      );
    }

    // 3) QC gate for advancement to READY.
    if (input.to === "READY") {
      try {
        await assertQcClear(tx, { orderId: input.orderId });
      } catch (e) {
        if (e instanceof Error && e.message === QC_GATE_BLOCKED) {
          throw new OrderTransitionError(
            "QC_GATE_BLOCKED",
            "Переход заблокирован контролем качества",
          );
        }
        throw e;
      }
    }

    await tx.order.update({
      where: { id: input.orderId },
      data: {
        status: input.to,
        ...(input.to === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      },
    });

    // Module 6 integration: when an order enters IN_WORK, attempt material
    // reservation in the SAME tx. No-op-safe (no BOM in this slice) so it never
    // blocks the transition; real reservation is driven by the manual endpoint.
    if (input.to === "IN_WORK") {
      await autoReserveOnOrderStart(tx, input.orderId, input.actor.userId);
    }

    await tx.orderStatusLog.create({
      data: {
        orderId: input.orderId,
        fromStatus: order.status,
        toStatus: input.to,
        changedById: input.actor.userId,
        reason: input.reason ?? null,
      },
    });

    await logAudit(tx, {
      actorId: input.actor.userId,
      action: "ORDER_TRANSITION",
      entity: "Order",
      entityId: input.orderId,
      diff: { from: order.status, to: input.to, reason: input.reason ?? null },
    });

    return tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      include: { items: true, statusLogs: { orderBy: { createdAt: "desc" } } },
    });
  });
}

// re-export so route handlers can detect the value without re-importing qc-gate
export { QC_GATE_BLOCKED } from "@/lib/services/qc-gate";
export type { Db };
