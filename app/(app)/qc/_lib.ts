// Shared types + helpers for the QC (ОТК) module pages.
// English comments, Russian UI literals. No t() in module-level constants
// (lesson #23) — these are plain string maps used at render time only.

import type { TranslationKey } from "@/lib/i18n";

// ----------------------------- domain enums ----------------------------------

export type QcResult = "PASS" | "FAIL_REWORK" | "FAIL_SCRAP" | "CONDITIONAL";

export type DefectType =
  | "DIMENSIONAL"
  | "WELD"
  | "SURFACE"
  | "MATERIAL"
  | "ASSEMBLY"
  | "DOCUMENTATION"
  | "OTHER";

export const DEFECT_TYPES: DefectType[] = [
  "DIMENSIONAL",
  "WELD",
  "SURFACE",
  "MATERIAL",
  "ASSEMBLY",
  "DOCUMENTATION",
  "OTHER",
];

// Russian labels for defect types (no i18n keys exist for these yet).
export const DEFECT_TYPE_LABEL: Record<DefectType, string> = {
  DIMENSIONAL: "Размерный",
  WELD: "Сварной шов",
  SURFACE: "Поверхность",
  MATERIAL: "Материал",
  ASSEMBLY: "Сборка",
  DOCUMENTATION: "Документация",
  OTHER: "Прочее",
};

// Reusable i18n key for a QC result label (these keys exist in ru.ts).
export function qcResultKey(r: QcResult): TranslationKey {
  return `qc.result.${r}` as TranslationKey;
}

// Per-result meta: tone + a short explanation of the QC consequence.
export interface ResultMeta {
  /** badge tone (matches Badge.tsx tone set) */
  tone: "green" | "amber" | "red" | "orange";
  /** what happens downstream — the load-bearing QC logic, shown in UI */
  effect: string;
}

export const RESULT_META: Record<QcResult, ResultMeta> = {
  PASS: {
    tone: "green",
    effect: "Изделие проходит дальше по маршруту (следующая операция/готово). Требуется минимум 1 фото.",
  },
  FAIL_REWORK: {
    tone: "amber",
    effect: "Исправимый брак — задача уходит в доработку (REWORK).",
  },
  FAIL_SCRAP: {
    tone: "red",
    effect: "Неисправимый брак — изделие бракуется, паспорт помечается SCRAPPED.",
  },
  CONDITIONAL: {
    tone: "orange",
    effect: "Условный пропуск — задача остаётся на контроле до разрешения (override) директором/технологом.",
  },
};

// --------------------------- checklist template ------------------------------

export type ChecklistFieldType = "tolerance" | "binary";

export interface ChecklistField {
  key: string;
  label: string;
  type: ChecklistFieldType;
  unit?: string | null;
  min?: number | null;
  max?: number | null;
}

/** Safely coerce an unknown Json checklistTemplate into ChecklistField[]. */
export function parseChecklist(template: unknown): ChecklistField[] {
  const raw = extractFields(template);
  const out: ChecklistField[] = [];
  for (const f of raw) {
    if (!f || typeof f !== "object") continue;
    const o = f as Record<string, unknown>;
    const type = o.type === "binary" ? "binary" : "tolerance";
    const key = typeof o.key === "string" && o.key ? o.key : `f${out.length}`;
    const label = typeof o.label === "string" && o.label ? o.label : key;
    out.push({
      key,
      label,
      type,
      unit: typeof o.unit === "string" ? o.unit : null,
      min: numOrNull(o.min),
      max: numOrNull(o.max),
    });
  }
  return out;
}

function extractFields(template: unknown): unknown[] {
  if (Array.isArray(template)) return template;
  if (template && typeof template === "object") {
    const f = (template as Record<string, unknown>).fields;
    if (Array.isArray(f)) return f;
  }
  return [];
}

function numOrNull(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** True when a tolerance value falls outside [min, max] (when bounds exist). */
export function isOutOfTolerance(
  field: ChecklistField,
  value: number | null,
): boolean {
  if (value == null || Number.isNaN(value)) return false;
  if (field.min != null && value < field.min) return true;
  if (field.max != null && value > field.max) return true;
  return false;
}

// -------------------- sessionStorage bridge (queue → form) -------------------
// The queue page opens the inspection (it has the checkpoint + we fetch its
// template) and stashes context so the inspect form can render the checklist
// without an extra checkpoint fetch (the checkpoints API is TECHNOLOGIST-only).

export interface InspectBridge {
  inspectionId: string;
  checkpointId: string;
  checkpointName: string;
  checklistTemplate: unknown;
}

const BRIDGE_PREFIX = "caspiy.qc.inspect.";

export function stashBridge(taskId: string, data: InspectBridge): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(BRIDGE_PREFIX + taskId, JSON.stringify(data));
  } catch {
    /* sessionStorage may be unavailable — form falls back to free-form */
  }
}

export function readBridge(taskId: string): InspectBridge | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(BRIDGE_PREFIX + taskId);
    return raw ? (JSON.parse(raw) as InspectBridge) : null;
  } catch {
    return null;
  }
}

export function clearBridge(taskId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(BRIDGE_PREFIX + taskId);
  } catch {
    /* ignore */
  }
}
