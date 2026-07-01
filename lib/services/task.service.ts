import { Prisma } from "@prisma/client";
import type {
  ProductionTask,
  TaskStatus,
  WorkCenterKind,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { canTaskTransition, taskCompletionTarget } from "@/lib/fsm/task-fsm";
import {
  recomputeItemStatus,
  recomputeOrderStatus,
} from "@/lib/services/order.service";
import { logAudit } from "@/lib/services/audit.service";
import { generatePassports } from "@/lib/services/passport.service";

/**
 * MODULE 2 — Production tasks / route sheets / timing service.
 *
 * Route generation is HYBRID: technological order is BLANKING→MACHINING→
 * WELDING→PAINTING; for each item we emit one ProductionTask per work-center
 * kind that has an OperationStandard for the product (norm-driven). When the
 * product has NO standards at all, we still emit a default 4-step route with
 * noNorm=true (never block production). normMinutes comes from the standard;
 * absent → normMinutes=0 + noNorm=true. requiresQc is true when a mandatory
 * QcCheckpoint exists for the step's work center.
 *
 * Start/finish are IDEMPOTENT and race-safe (lesson #90/#94): we lock the task
 * row with SELECT ... FOR UPDATE and read its status UNDER the lock before
 * branching, so a double-scan can never double-advance. actualMinutes is
 * derived from the real PG startedAt/finishedAt timestamps — never trust the
 * client clock.
 */

type Tx = Prisma.TransactionClient;

const TECH_ORDER: WorkCenterKind[] = [
  "BLANKING",
  "MACHINING",
  "WELDING",
  "PAINTING",
];

export class TaskServiceError extends Error {
  constructor(
    readonly code:
      | "ORDER_NOT_FOUND"
      | "TASK_NOT_FOUND"
      | "NO_WORK_CENTERS"
      | "INVALID_TRANSITION"
      | "TASK_NOT_STARTABLE"
      | "TASK_NOT_FINISHABLE"
      | "FORBIDDEN",
    message: string,
  ) {
    super(message);
    this.name = "TaskServiceError";
  }
}

/** Guard a task transition through the FSM before writing it. */
function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTaskTransition(from, to)) {
    throw new TaskServiceError(
      "INVALID_TRANSITION",
      `Недопустимый переход задачи ${from} → ${to}`,
    );
  }
}

/**
 * Compute whole-minute elapsed time between two timestamps. Server-side only —
 * derived from PG TIMESTAMP values, rounded to the nearest minute (min 0).
 */
function elapsedMinutes(startedAt: Date, finishedAt: Date): number {
  const ms = finishedAt.getTime() - startedAt.getTime();
  return Math.max(0, Math.round(ms / 60000));
}

// ------------------------------ generateRoute ------------------------------

export interface GenerateRouteActor {
  userId: string;
}

/**
 * Hybrid auto-generation of route sheets for every item of an order.
 * Idempotent: if any item already has tasks, the existing tasks are returned
 * unchanged (no duplication). The technologist refines later via assign/PATCH.
 */
export async function generateRoute(
  orderId: string,
  actor: GenerateRouteActor,
): Promise<ProductionTask[]> {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        items: { select: { id: true, productId: true } },
      },
    });
    if (!order) {
      throw new TaskServiceError("ORDER_NOT_FOUND", "Заказ не найден");
    }

    // Idempotency: if a route already exists for any item, return everything.
    const existing = await tx.productionTask.findMany({
      where: { orderItem: { is: { orderId } } },
      orderBy: [{ orderItemId: "asc" }, { seq: "asc" }],
    });
    if (existing.length > 0) {
      return existing;
    }

    // Resolve one WorkCenter per kind (technological backbone). A kind may map
    // to multiple physical work centers; we pick a deterministic one per kind.
    const workCenters = await tx.workCenter.findMany({
      select: { id: true, kind: true },
      orderBy: { createdAt: "asc" },
    });
    const wcByKind = new Map<WorkCenterKind, string>();
    workCenters.forEach((wc) => {
      if (!wcByKind.has(wc.kind)) wcByKind.set(wc.kind, wc.id);
    });
    if (wcByKind.size === 0) {
      throw new TaskServiceError(
        "NO_WORK_CENTERS",
        "Не настроены производственные участки",
      );
    }

    // Mandatory QC checkpoints keyed by work center → drives requiresQc.
    const checkpoints = await tx.qcCheckpoint.findMany({
      where: { isMandatory: true },
      select: { workCenterId: true },
    });
    const qcWorkCenters = new Set(checkpoints.map((c) => c.workCenterId));

    const created: ProductionTask[] = [];

    for (const item of order.items) {
      const standards = await tx.operationStandard.findMany({
        where: { productId: item.productId },
        select: { workCenterKind: true, normMinutes: true },
      });
      const normByKind = new Map<WorkCenterKind, number>();
      standards.forEach((s) => normByKind.set(s.workCenterKind, s.normMinutes));

      // Norm-driven steps if any standard exists; otherwise default full route.
      const hasStandards = normByKind.size > 0;
      const kinds = TECH_ORDER.filter((k) => {
        if (!wcByKind.has(k)) return false; // no work center for this kind
        if (hasStandards) return normByKind.has(k);
        return true; // default route across all configured kinds
      });

      // Defensive: if filtering produced nothing (e.g. standards reference
      // kinds without a work center), fall back to every configured kind.
      const finalKinds =
        kinds.length > 0 ? kinds : TECH_ORDER.filter((k) => wcByKind.has(k));

      let seq = 1;
      for (const kind of finalKinds) {
        const workCenterId = wcByKind.get(kind)!;
        const norm = normByKind.get(kind);
        const noNorm = norm === undefined;
        const task = await tx.productionTask.create({
          data: {
            orderItemId: item.id,
            workCenterId,
            seq,
            status: seq === 1 ? "RESERVED" : "PENDING",
            normMinutes: noNorm ? 0 : norm,
            noNorm,
            requiresQc: qcWorkCenters.has(workCenterId),
          },
        });
        created.push(task);
        seq += 1;
      }

      // MODULE 3 (additive): per-unit digital passports appear when the route
      // is launched. Idempotent + tx-bound — never breaks route generation.
      await generatePassports(tx, item.id);

      await recomputeItemStatus(tx, item.id);
    }

    await recomputeOrderStatus(tx, orderId, actor.userId);

    await logAudit(tx, {
      actorId: actor.userId,
      action: "ROUTE_GENERATE",
      entity: "Order",
      entityId: orderId,
      diff: { itemCount: order.items.length, taskCount: created.length },
    });

    return created;
  });
}

// ------------------------------- assignTask --------------------------------

export interface AssignTaskInput {
  machineId?: string | null;
  assigneeId?: string | null;
  brigade?: string | null;
}

/**
 * Set machine / assignee / brigade on a task. Pure allocation — does not move
 * the FSM. Captures the old state BEFORE the update for the audit diff.
 */
export async function assignTask(
  taskId: string,
  input: AssignTaskInput,
  actor: { userId: string },
): Promise<ProductionTask> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.productionTask.findUnique({
      where: { id: taskId },
      select: { machineId: true, assigneeId: true, brigade: true },
    });
    if (!before) {
      throw new TaskServiceError("TASK_NOT_FOUND", "Задача не найдена");
    }

    const updated = await tx.productionTask.update({
      where: { id: taskId },
      data: {
        ...(input.machineId !== undefined ? { machineId: input.machineId } : {}),
        ...(input.assigneeId !== undefined
          ? { assigneeId: input.assigneeId }
          : {}),
        ...(input.brigade !== undefined ? { brigade: input.brigade } : {}),
      },
    });

    await logAudit(tx, {
      actorId: actor.userId,
      action: "TASK_ASSIGN",
      entity: "ProductionTask",
      entityId: taskId,
      diff: {
        before,
        after: {
          machineId: updated.machineId,
          assigneeId: updated.assigneeId,
          brigade: updated.brigade,
        },
      },
    });

    return updated;
  });
}

// -------------------------------- startTask --------------------------------

export interface StartTaskInput {
  source?: "terminal" | "scan";
}

/**
 * Start a task: RESERVED→IN_PROGRESS, startedAt=now. IDEMPOTENT — a task already
 * IN_PROGRESS is returned unchanged (double-scan safe). The row is locked with
 * SELECT ... FOR UPDATE before its status is read (lesson #94 TOCTOU), so two
 * concurrent scans can never double-start. Authorization: an OPERATOR may start
 * only a task assigned to them; TECHNOLOGIST/ADMIN may start any.
 */
export async function startTask(
  taskId: string,
  actor: { userId: string; role: string },
  input: StartTaskInput = {},
): Promise<ProductionTask> {
  return prisma.$transaction(async (tx) => {
    // Lock the row first.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "ProductionTask" WHERE id = ${taskId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new TaskServiceError("TASK_NOT_FOUND", "Задача не найдена");
    }

    // Read state UNDER the lock.
    const task = await tx.productionTask.findUniqueOrThrow({
      where: { id: taskId },
      select: {
        id: true,
        status: true,
        assigneeId: true,
        machineId: true,
        startedAt: true,
        orderItemId: true,
      },
    });

    // Authorization: operators only on their own task.
    assertOperatorOwnership(actor, task.assigneeId);

    // Idempotent: already running → return as-is (safe double scan).
    if (task.status === "IN_PROGRESS") {
      return tx.productionTask.findUniqueOrThrow({ where: { id: taskId } });
    }

    if (task.status !== "RESERVED") {
      throw new TaskServiceError(
        "TASK_NOT_STARTABLE",
        `Задачу нельзя запустить из статуса ${task.status}`,
      );
    }
    assertTransition(task.status, "IN_PROGRESS");

    const updated = await tx.productionTask.update({
      where: { id: taskId },
      data: { status: "IN_PROGRESS", startedAt: new Date() },
    });

    // Optionally mark the machine RUNNING.
    if (task.machineId) {
      await tx.machine.update({
        where: { id: task.machineId },
        data: { status: "RUNNING" },
      });
    }

    // Recompute item → PRODUCTION, then order → PRODUCTION.
    await recomputeItemStatus(tx, task.orderItemId);
    const orderId = await orderIdForItem(tx, task.orderItemId);
    await recomputeOrderStatus(tx, orderId, actor.userId);

    await logAudit(tx, {
      actorId: actor.userId,
      action: "TASK_START",
      entity: "ProductionTask",
      entityId: taskId,
      diff: { from: task.status, to: "IN_PROGRESS", source: input.source ?? null },
    });

    return updated;
  });
}

// -------------------------------- finishTask -------------------------------

/**
 * Finish a task: IN_PROGRESS → (requiresQc? QC_HOLD : DONE), finishedAt=now.
 * actualMinutes is derived from the real startedAt/finishedAt timestamps;
 * deviationMinutes = actualMinutes − normMinutes (only when norms apply).
 * IDEMPOTENT — a task already past IN_PROGRESS is returned unchanged. Same
 * row-lock-before-read + ownership rules as startTask.
 */
export async function finishTask(
  taskId: string,
  actor: { userId: string; role: string },
): Promise<ProductionTask> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "ProductionTask" WHERE id = ${taskId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new TaskServiceError("TASK_NOT_FOUND", "Задача не найдена");
    }

    const task = await tx.productionTask.findUniqueOrThrow({
      where: { id: taskId },
      select: {
        id: true,
        status: true,
        assigneeId: true,
        machineId: true,
        startedAt: true,
        normMinutes: true,
        noNorm: true,
        requiresQc: true,
        orderItemId: true,
      },
    });

    assertOperatorOwnership(actor, task.assigneeId);

    // Idempotent: already finished/handed to QC → return unchanged.
    if (task.status !== "IN_PROGRESS") {
      if (
        task.status === "QC_HOLD" ||
        task.status === "QC_PASSED" ||
        task.status === "DONE"
      ) {
        return tx.productionTask.findUniqueOrThrow({ where: { id: taskId } });
      }
      throw new TaskServiceError(
        "TASK_NOT_FINISHABLE",
        `Задачу нельзя завершить из статуса ${task.status}`,
      );
    }

    const target = taskCompletionTarget(task.requiresQc);
    assertTransition(task.status, target);

    const finishedAt = new Date();
    const startedAt = task.startedAt ?? finishedAt;
    const actualMinutes = elapsedMinutes(startedAt, finishedAt);
    const deviationMinutes = task.noNorm
      ? null
      : actualMinutes - task.normMinutes;

    const updated = await tx.productionTask.update({
      where: { id: taskId },
      data: {
        status: target,
        finishedAt,
        actualMinutes,
        deviationMinutes,
      },
    });

    // Free the machine when the operator finishes the step and accrue its
    // running hours from the real elapsed time (minutes → hours). Drives OEE
    // availability + the ППР maintenance-interval countdown.
    if (task.machineId) {
      await tx.machine.update({
        where: { id: task.machineId },
        data: {
          status: "IDLE",
          runningHours: { increment: new Prisma.Decimal(actualMinutes / 60) },
        },
      });
    }

    // When this step is DONE, promote the next step of the item to RESERVED.
    if (target === "DONE") {
      const next = await tx.productionTask.findFirst({
        where: { orderItemId: task.orderItemId, status: "PENDING" },
        orderBy: { seq: "asc" },
        select: { id: true, status: true },
      });
      if (next) {
        await tx.productionTask.update({
          where: { id: next.id },
          data: { status: "RESERVED" },
        });
      }
    }

    await recomputeItemStatus(tx, task.orderItemId);
    const orderId = await orderIdForItem(tx, task.orderItemId);
    await recomputeOrderStatus(tx, orderId, actor.userId);

    await logAudit(tx, {
      actorId: actor.userId,
      action: "TASK_FINISH",
      entity: "ProductionTask",
      entityId: taskId,
      diff: {
        from: task.status,
        to: target,
        actualMinutes,
        deviationMinutes,
      },
    });

    return updated;
  });
}

// -------------------------------- resolveScan ------------------------------

export type ScanResult =
  | { type: "PASSPORT"; passport: unknown }
  | { type: "ORDER"; order: unknown }
  | { type: "TASK"; task: unknown }
  | { type: "UNKNOWN" };

/**
 * Resolve a scanned/typed code for the shop-floor terminal. Tries, in order:
 *   passport uid → order number → task id.
 */
export async function resolveScan(code: string): Promise<ScanResult> {
  const trimmed = code.trim();
  if (!trimmed) return { type: "UNKNOWN" };

  const passport = await prisma.productPassport.findUnique({
    where: { uid: trimmed },
    include: {
      orderItem: {
        include: {
          product: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, number: true, status: true } },
        },
      },
    },
  });
  if (passport) return { type: "PASSPORT", passport };

  const order = await prisma.order.findUnique({
    where: { number: trimmed },
    include: {
      counterparty: { select: { id: true, name: true } },
      _count: { select: { items: true } },
    },
  });
  if (order) return { type: "ORDER", order };

  const task = await prisma.productionTask.findUnique({
    where: { id: trimmed },
    include: {
      orderItem: {
        include: {
          product: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, number: true } },
        },
      },
      workCenter: { select: { id: true, kind: true, name: true } },
      machine: { select: { id: true, name: true, inventoryNo: true } },
      assignee: { select: { id: true, fullName: true } },
    },
  });
  if (task) return { type: "TASK", task };

  return { type: "UNKNOWN" };
}

// -------------------------------- helpers ----------------------------------

/** OPERATOR may act only on their own task; elevated roles bypass. */
function assertOperatorOwnership(
  actor: { userId: string; role: string },
  assigneeId: string | null,
): void {
  if (actor.role === "TECHNOLOGIST" || actor.role === "ADMIN") return;
  if (actor.role === "OPERATOR") {
    if (assigneeId && assigneeId === actor.userId) return;
    throw new TaskServiceError(
      "FORBIDDEN",
      "Оператор может работать только с назначенной ему задачей",
    );
  }
  // Other roles are gated at the route layer; default-deny here.
  throw new TaskServiceError(
    "FORBIDDEN",
    "Недостаточно прав для операции с задачей",
  );
}

async function orderIdForItem(tx: Tx, orderItemId: string): Promise<string> {
  const item = await tx.orderItem.findUniqueOrThrow({
    where: { id: orderItemId },
    select: { orderId: true },
  });
  return item.orderId;
}
