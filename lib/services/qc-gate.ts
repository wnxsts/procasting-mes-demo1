import type { Prisma } from "@prisma/client";

/**
 * Central QC gate. The SINGLE point that blocks production/order advancement
 * when a mandatory checkpoint lacks a valid passing inspection.
 *
 * Contract (FINAL — Lane B/C import this signature):
 *   - Must be called INSIDE a $transaction (pass the tx client).
 *   - Throws Error("QC_GATE_BLOCKED") when a mandatory checkpoint has no
 *     inspection with result === "PASS", or "CONDITIONAL" with a valid
 *     override (overrideById set).
 *   - Resolves (void) when clear.
 *
 * Provide exactly one of { taskId, orderId }:
 *   - taskId  → checks the mandatory checkpoints tied to that task's work center.
 *   - orderId → checks every task across the order's items.
 */

export type QcGateScope =
  | { taskId: string; orderId?: never }
  | { orderId: string; taskId?: never };

export const QC_GATE_BLOCKED = "QC_GATE_BLOCKED";

export async function assertQcClear(
  tx: Prisma.TransactionClient,
  scope: QcGateScope,
): Promise<void> {
  // Validate scope shape (exactly one selector).
  const hasTask = "taskId" in scope && !!scope.taskId;
  const hasOrder = "orderId" in scope && !!scope.orderId;
  if (hasTask === hasOrder) {
    throw new Error("assertQcClear: provide exactly one of { taskId, orderId }");
  }

  // Resolve the set of QC-requiring tasks in scope (read-only under the tx).
  const where = hasTask
    ? { id: scope.taskId, requiresQc: true }
    : {
        requiresQc: true,
        orderItem: { is: { orderId: scope.orderId } },
      };

  const tasks = await tx.productionTask.findMany({
    where,
    select: {
      id: true,
      inspections: {
        select: { result: true, overrideById: true },
      },
    },
  });

  // Every QC-requiring task must carry at least one valid passing inspection:
  //   result === "PASS", OR result === "CONDITIONAL" with an override applied.
  for (const task of tasks) {
    const cleared = task.inspections.some(
      (ins) =>
        ins.result === "PASS" ||
        (ins.result === "CONDITIONAL" && ins.overrideById != null),
    );
    if (!cleared) {
      throw new Error(QC_GATE_BLOCKED);
    }
  }
}
