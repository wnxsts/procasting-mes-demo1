import type { TaskStatus } from "@prisma/client";

/**
 * ProductionTask FSM. Pure, DB-free, unit-testable.
 * PENDING→RESERVED→IN_PROGRESS→(requiresQc? QC_HOLD : DONE)
 *   QC_HOLD→QC_PASSED→DONE
 *   QC_HOLD→REWORK→IN_PROGRESS
 * The requiresQc branching is resolved by the caller; both targets are listed
 * as structurally allowed from IN_PROGRESS.
 */

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  PENDING: ["RESERVED", "CANCELLED"],
  RESERVED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["QC_HOLD", "DONE", "CANCELLED"],
  QC_HOLD: ["QC_PASSED", "REWORK", "CANCELLED"],
  QC_PASSED: ["DONE"],
  REWORK: ["IN_PROGRESS", "CANCELLED"],
  DONE: [],
  CANCELLED: [],
};

export function allowedTaskTransitions(from: TaskStatus): TaskStatus[] {
  return TRANSITIONS[from] ?? [];
}

export function canTaskTransition(from: TaskStatus, to: TaskStatus): boolean {
  return allowedTaskTransitions(from).includes(to);
}

/**
 * Resolve the next status after IN_PROGRESS completion based on QC requirement.
 */
export function taskCompletionTarget(requiresQc: boolean): TaskStatus {
  return requiresQc ? "QC_HOLD" : "DONE";
}
