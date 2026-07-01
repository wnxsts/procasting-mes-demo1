import { clsx } from "clsx";
import type { ReactNode } from "react";

/**
 * Status badge. Order-status colours follow the lifecycle spec:
 *  NEW=grey, IN_WORK=blue, PRODUCTION=purple, QC=orange, READY=green,
 *  SHIPPED=teal/emerald, PARTIALLY_SHIPPED=teal, CANCELLED=red, ON_HOLD=amber.
 */

type Tone =
  | "grey"
  | "blue"
  | "purple"
  | "orange"
  | "green"
  | "teal"
  | "red"
  | "amber";

const TONES: Record<Tone, string> = {
  grey: "bg-slate-100 text-slate-600 ring-slate-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  purple: "bg-violet-50 text-violet-700 ring-violet-200",
  orange: "bg-orange-50 text-orange-700 ring-orange-200",
  green: "bg-green-50 text-green-700 ring-green-200",
  teal: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
};

// Order status → tone map (exhaustive over the OrderStatus enum).
const ORDER_STATUS_TONE: Record<string, Tone> = {
  NEW: "grey",
  IN_WORK: "blue",
  PRODUCTION: "purple",
  QC: "orange",
  READY: "green",
  PARTIALLY_SHIPPED: "teal",
  SHIPPED: "teal",
  ON_HOLD: "amber",
  CANCELLED: "red",
};

// Task status → tone map.
const TASK_STATUS_TONE: Record<string, Tone> = {
  PENDING: "grey",
  RESERVED: "blue",
  IN_PROGRESS: "blue",
  QC_HOLD: "orange",
  QC_PASSED: "green",
  DONE: "green",
  REWORK: "amber",
  CANCELLED: "red",
};

interface BadgeProps {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}

export function Badge({ children, tone = "grey", className }: BadgeProps) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function orderStatusTone(status: string): Tone {
  return ORDER_STATUS_TONE[status] ?? "grey";
}

export function taskStatusTone(status: string): Tone {
  return TASK_STATUS_TONE[status] ?? "grey";
}

interface StatusBadgeProps {
  status: string;
  label: string;
  kind?: "order" | "task";
  className?: string;
}

/** Convenience badge that picks the tone from an order/task status code. */
export function StatusBadge({ status, label, kind = "order", className }: StatusBadgeProps) {
  const tone = kind === "task" ? taskStatusTone(status) : orderStatusTone(status);
  return (
    <Badge tone={tone} className={className}>
      {label}
    </Badge>
  );
}
