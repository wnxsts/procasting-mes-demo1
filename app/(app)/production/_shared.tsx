"use client";

/**
 * Shared types + helpers for MODULE 2 (Production tasks / shop-floor terminal).
 *
 * Note on i18n: the design-system `t()` only accepts keys that exist in
 * lib/i18n (which we must not modify here). We therefore use the existing
 * generic keys (task.status.*, role.*, common.*) via the bound translator and
 * inline Russian literals for production-specific labels (English comments).
 */

import type { TranslationKey } from "@/lib/i18n";

export type T = (key: TranslationKey) => string;

export type TaskStatus =
  | "PENDING"
  | "RESERVED"
  | "IN_PROGRESS"
  | "QC_HOLD"
  | "QC_PASSED"
  | "DONE"
  | "REWORK"
  | "CANCELLED";

export type WorkCenterKind = "BLANKING" | "MACHINING" | "WELDING" | "PAINTING";

// Russian labels for work-center kinds (no i18n key exists for these).
export const WORK_CENTER_KIND_LABEL: Record<WorkCenterKind, string> = {
  BLANKING: "Заготовка",
  MACHINING: "Механообработка",
  WELDING: "Сварка",
  PAINTING: "Окраска",
};

export function workCenterKindLabel(kind: string | null | undefined): string {
  if (!kind) return "—";
  return WORK_CENTER_KIND_LABEL[kind as WorkCenterKind] ?? kind;
}

// ------------------------------- task shapes -------------------------------
// Mirror app/api/tasks payloads (camelCase already).

export interface TaskProductRef {
  id: string;
  code: string;
  name: string;
  unit?: string;
}

export interface TaskOrderRef {
  id: string;
  number: string;
  status?: string;
}

export interface TaskOrderItemRef {
  id: string;
  qty: number;
  product: TaskProductRef;
  order: TaskOrderRef;
}

export interface TaskWorkCenterRef {
  id: string;
  kind: string;
  name: string;
}

export interface TaskMachineRef {
  id: string;
  name: string;
  inventoryNo: string;
  status?: string;
}

export interface TaskAssigneeRef {
  id: string;
  fullName: string;
  role?: string;
}

/** Row shape from GET /api/tasks (list). */
export interface TaskRow {
  id: string;
  seq: number;
  status: TaskStatus;
  brigade: string | null;
  normMinutes: number;
  noNorm: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  actualMinutes: number | null;
  deviationMinutes: number | null;
  requiresQc: boolean;
  orderItem: TaskOrderItemRef | null;
  workCenter: TaskWorkCenterRef | null;
  machine: TaskMachineRef | null;
  assignee: TaskAssigneeRef | null;
}

export interface InspectionRow {
  id: string;
  result: string | null;
  passedAt: string | null;
  overrideReason: string | null;
  createdAt: string;
  checkpoint: { id: string; name: string; isMandatory: boolean } | null;
  inspector: { id: string; fullName: string } | null;
}

/** Detail shape from GET /api/tasks/[id]. */
export interface TaskDetail extends TaskRow {
  orderItem:
    | (TaskOrderItemRef & { product: TaskProductRef & { unit?: string } })
    | null;
  inspections?: InspectionRow[];
}

// ----------------------------- deviation badge -----------------------------

export interface DeviationView {
  /** "нет нормы" | "—" | "+12 мин" | "−5 мин" */
  label: string;
  tone: "grey" | "green" | "red";
}

/**
 * Deviation rendering rule:
 *   noNorm                → grey "нет нормы"
 *   deviationMinutes null → grey "—" (not finished yet)
 *   > 0  (over the norm)  → red
 *   <= 0 (within norm)    → green
 */
export function deviationView(task: {
  noNorm: boolean;
  deviationMinutes: number | null;
}): DeviationView {
  if (task.noNorm) return { label: "нет нормы", tone: "grey" };
  if (task.deviationMinutes === null) return { label: "—", tone: "grey" };
  const d = task.deviationMinutes;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  const abs = Math.abs(d);
  return {
    label: `${sign}${abs} мин`,
    tone: d > 0 ? "red" : "green",
  };
}

export const DEVIATION_TONE_CLASS: Record<DeviationView["tone"], string> = {
  grey: "text-brand-slate",
  green: "text-green-600",
  red: "text-red-600",
};

// ------------------------------- norm / fact -------------------------------

export function normFactLabel(task: {
  noNorm: boolean;
  normMinutes: number;
  actualMinutes: number | null;
}): string {
  const norm = task.noNorm ? "—" : `${task.normMinutes}`;
  const fact = task.actualMinutes === null ? "—" : `${task.actualMinutes}`;
  return `${norm} / ${fact} мин`;
}

// ------------------------------- role checks -------------------------------

export function canManageTasks(role: string | undefined): boolean {
  return role === "TECHNOLOGIST" || role === "ADMIN";
}

/**
 * Can the current user START/FINISH this task from the UI?
 * - TECHNOLOGIST / ADMIN: any task.
 * - OPERATOR: only their own (assignee === self). The backend enforces this
 *   too (403 FORBIDDEN) — the UI mirrors it to avoid dead buttons.
 */
export function canOperate(
  role: string | undefined,
  userId: string | undefined,
  assigneeId: string | null | undefined,
): boolean {
  if (role === "TECHNOLOGIST" || role === "ADMIN") return true;
  if (role === "OPERATOR") return !!userId && !!assigneeId && userId === assigneeId;
  return false;
}
