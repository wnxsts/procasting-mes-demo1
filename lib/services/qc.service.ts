import { Prisma } from "@prisma/client";
import type { DefectType, QcResult, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { canTaskTransition } from "@/lib/fsm/task-fsm";
import {
  recomputeItemStatus,
  recomputeOrderStatus,
} from "@/lib/services/order.service";
import { logAudit } from "@/lib/services/audit.service";
import { appendEventForItem } from "@/lib/services/passport.service";

/**
 * MODULE 4 — Quality Control service.
 *
 * Lifecycle of an inspection:
 *   task IN_PROGRESS → (finish, requiresQc) → QC_HOLD
 *   openInspection  → QcInspection(result=null)
 *   closeInspection → result drives the task FSM + item/order recompute:
 *       PASS         → QC_HOLD→QC_PASSED→(DONE | next task available)
 *       FAIL_REWORK  → QC_HOLD→REWORK
 *       FAIL_SCRAP   → QC_HOLD→CANCELLED + passport SCRAPPED
 *       CONDITIONAL  → stays QC_HOLD until overrideInspection
 *   overrideInspection (CONDITIONAL only) → QC_HOLD→QC_PASSED→(DONE | next)
 *
 * All task transitions are validated against lib/fsm/task-fsm before writing.
 * Task rows are updated directly via prisma (task.service does not exist yet).
 */

type Tx = Prisma.TransactionClient;

export class QcServiceError extends Error {
  constructor(
    readonly code:
      | "TASK_NOT_FOUND"
      | "INSPECTION_NOT_FOUND"
      | "TASK_NOT_IN_QC_HOLD"
      | "PHOTO_REQUIRED"
      | "INVALID_TRANSITION"
      | "NOT_CONDITIONAL"
      | "REASON_REQUIRED",
    message: string,
  ) {
    super(message);
    this.name = "QcServiceError";
  }
}

/** Guard a task transition through the FSM before writing it. */
function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTaskTransition(from, to)) {
    throw new QcServiceError(
      "INVALID_TRANSITION",
      `Недопустимый переход задачи ${from} → ${to}`,
    );
  }
}

// ----------------------------- openInspection -----------------------------

export interface OpenInspectionInput {
  taskId: string;
  checkpointId: string;
  inspectorId: string;
}

/**
 * Open (or return the existing open) inspection for a task+checkpoint.
 * The task must be in QC_HOLD. Idempotent: a still-open inspection
 * (result === null) for the same task+checkpoint is returned as-is.
 */
export async function openInspection(input: OpenInspectionInput) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.productionTask.findUnique({
      where: { id: input.taskId },
      select: { id: true, status: true },
    });
    if (!task) {
      throw new QcServiceError("TASK_NOT_FOUND", "Задача не найдена");
    }
    if (task.status !== "QC_HOLD") {
      throw new QcServiceError(
        "TASK_NOT_IN_QC_HOLD",
        "Инспекцию можно открыть только для задачи в статусе QC_HOLD",
      );
    }

    const existing = await tx.qcInspection.findFirst({
      where: {
        taskId: input.taskId,
        checkpointId: input.checkpointId,
        result: null,
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) return existing;

    const inspection = await tx.qcInspection.create({
      data: {
        taskId: input.taskId,
        checkpointId: input.checkpointId,
        inspectorId: input.inspectorId,
      },
    });

    await logAudit(tx, {
      actorId: input.inspectorId,
      action: "QC_OPEN",
      entity: "QcInspection",
      entityId: inspection.id,
      diff: { taskId: input.taskId, checkpointId: input.checkpointId },
    });

    return inspection;
  });
}

// ----------------------------- closeInspection -----------------------------

export interface DefectInput {
  type: DefectType;
  description: string;
  severity?: string | null;
}

export interface CloseInspectionInput {
  inspectionId: string;
  inspectorId: string;
  measurements: Prisma.InputJsonValue;
  result: QcResult;
  defects?: DefectInput[];
  photoUrls?: string[];
}

/**
 * Close an open inspection with a verdict. Whole body runs in one $transaction.
 * Advances the production route on PASS, branches to REWORK/SCRAP on failure,
 * and leaves CONDITIONAL pending an override. Recomputes item + order caches.
 */
export async function closeInspection(input: CloseInspectionInput) {
  return prisma.$transaction(async (tx) => {
    const inspection = await tx.qcInspection.findUnique({
      where: { id: input.inspectionId },
      include: {
        task: {
          select: {
            id: true,
            status: true,
            seq: true,
            orderItemId: true,
            orderItem: { select: { orderId: true } },
          },
        },
      },
    });
    if (!inspection) {
      throw new QcServiceError(
        "INSPECTION_NOT_FOUND",
        "Инспекция не найдена",
      );
    }

    const task = inspection.task;
    if (task.status !== "QC_HOLD") {
      throw new QcServiceError(
        "TASK_NOT_IN_QC_HOLD",
        "Задача не находится в QC_HOLD",
      );
    }

    const photoUrls = input.photoUrls ?? [];
    const defects = input.defects ?? [];

    // PHOTO-INVARIANT: a PASS verdict must be backed by ≥1 evidence photo.
    if (input.result === "PASS" && photoUrls.length === 0) {
      throw new QcServiceError(
        "PHOTO_REQUIRED",
        "Для приёмки требуется минимум одно фото",
      );
    }

    const orderItemId = task.orderItemId;
    const orderId = task.orderItem.orderId;

    // Persist the completed checklist + verdict on the inspection row.
    await tx.qcInspection.update({
      where: { id: inspection.id },
      data: {
        measurements: input.measurements,
        result: input.result,
        ...(input.result === "PASS" ? { passedAt: new Date() } : {}),
      },
    });

    // Photo evidence (any verdict that provided photos).
    for (const url of photoUrls) {
      await tx.passportMedia.create({
        data: {
          kind: "QC",
          url,
          inspectionId: inspection.id,
          uploadedById: input.inspectorId,
        },
      });
    }

    // Defect records for failure verdicts.
    if (input.result === "FAIL_REWORK" || input.result === "FAIL_SCRAP") {
      for (const d of defects) {
        await tx.defect.create({
          data: {
            inspectionId: inspection.id,
            type: d.type,
            description: d.description,
            severity: d.severity ?? null,
          },
        });
      }
    }

    // Drive the task FSM + downstream caches per verdict.
    if (input.result === "PASS") {
      await advanceTaskAfterPass(tx, task.id, orderItemId, task.seq);
      // MODULE 3 (additive): record the QC pass on every passport of the item.
      // Safe when the item has no passports (no-op). Never breaks closeInspection.
      await appendEventForItem(tx, orderItemId, {
        eventType: "QC_PASSED",
        taskId: task.id,
        params: {
          inspectionId: inspection.id,
          taskSeq: task.seq,
          measurements: input.measurements,
        },
      });
    } else if (input.result === "FAIL_REWORK") {
      assertTransition(task.status, "REWORK");
      await tx.productionTask.update({
        where: { id: task.id },
        data: { status: "REWORK" },
      });
    } else if (input.result === "FAIL_SCRAP") {
      assertTransition(task.status, "CANCELLED");
      await tx.productionTask.update({
        where: { id: task.id },
        data: { status: "CANCELLED" },
      });
      // Mark the physical passport(s) for this item as scrapped, if any.
      await tx.productPassport.updateMany({
        where: { orderItemId, status: { not: "SCRAPPED" } },
        data: { status: "SCRAPPED" },
      });
    }
    // CONDITIONAL: task intentionally stays in QC_HOLD until override.

    await recomputeItemStatus(tx, orderItemId);
    await recomputeOrderStatus(tx, orderId);

    await logAudit(tx, {
      actorId: input.inspectorId,
      action: "QC_CLOSE",
      entity: "QcInspection",
      entityId: inspection.id,
      diff: {
        result: input.result,
        taskId: task.id,
        defectCount: defects.length,
        photoCount: photoUrls.length,
      },
    });

    return tx.qcInspection.findUniqueOrThrow({
      where: { id: inspection.id },
      include: { defects: true, media: true },
    });
  });
}

// ---------------------------- overrideInspection ----------------------------

export interface OverrideInspectionInput {
  inspectionId: string;
  overrideById: string;
  reason: string;
}

/**
 * Apply a managerial override to a CONDITIONAL inspection. This makes the gate
 * treat the inspection as passing, so the task advances QC_HOLD→QC_PASSED→
 * (DONE | next). Reason is mandatory.
 */
export async function overrideInspection(input: OverrideInspectionInput) {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new QcServiceError(
      "REASON_REQUIRED",
      "Причина override обязательна",
    );
  }

  return prisma.$transaction(async (tx) => {
    const inspection = await tx.qcInspection.findUnique({
      where: { id: input.inspectionId },
      include: {
        task: {
          select: {
            id: true,
            status: true,
            seq: true,
            orderItemId: true,
            orderItem: { select: { orderId: true } },
          },
        },
      },
    });
    if (!inspection) {
      throw new QcServiceError(
        "INSPECTION_NOT_FOUND",
        "Инспекция не найдена",
      );
    }
    if (inspection.result !== "CONDITIONAL") {
      throw new QcServiceError(
        "NOT_CONDITIONAL",
        "Override применим только к условно-годной инспекции",
      );
    }

    const task = inspection.task;
    const orderItemId = task.orderItemId;
    const orderId = task.orderItem.orderId;

    await tx.qcInspection.update({
      where: { id: inspection.id },
      data: {
        overrideById: input.overrideById,
        overrideReason: input.reason,
        passedAt: new Date(),
      },
    });

    if (task.status === "QC_HOLD") {
      await advanceTaskAfterPass(tx, task.id, orderItemId, task.seq);
    }

    await recomputeItemStatus(tx, orderItemId);
    await recomputeOrderStatus(tx, orderId);

    await logAudit(tx, {
      actorId: input.overrideById,
      action: "QC_OVERRIDE",
      entity: "QcInspection",
      entityId: inspection.id,
      diff: { reason: input.reason, taskId: task.id },
    });

    return tx.qcInspection.findUniqueOrThrow({
      where: { id: inspection.id },
      include: { defects: true, media: true },
    });
  });
}

// ------------------------------- internals -------------------------------

/**
 * Transition a passing task QC_HOLD→QC_PASSED, then resolve the route:
 *   - last operation of the item → QC_PASSED→DONE
 *   - otherwise → stays QC_PASSED and the next task (by seq) becomes available
 *     (PENDING→RESERVED) so production can pick it up.
 */
async function advanceTaskAfterPass(
  tx: Tx,
  taskId: string,
  orderItemId: string,
  seq: number,
): Promise<void> {
  assertTransition("QC_HOLD", "QC_PASSED");
  await tx.productionTask.update({
    where: { id: taskId },
    data: { status: "QC_PASSED" },
  });

  const nextTask = await tx.productionTask.findFirst({
    where: {
      orderItemId,
      seq: { gt: seq },
      status: { not: "CANCELLED" },
    },
    orderBy: { seq: "asc" },
    select: { id: true, status: true },
  });

  if (!nextTask) {
    // Last operation of the route — this task is fully complete.
    assertTransition("QC_PASSED", "DONE");
    await tx.productionTask.update({
      where: { id: taskId },
      data: { status: "DONE" },
    });
    return;
  }

  // Make the next operation available for the shop floor.
  if (nextTask.status === "PENDING") {
    assertTransition("PENDING", "RESERVED");
    await tx.productionTask.update({
      where: { id: nextTask.id },
      data: { status: "RESERVED" },
    });
  }
}
