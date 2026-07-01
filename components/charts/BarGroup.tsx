"use client";

import { clsx } from "clsx";

export interface BarItem {
  label: string;
  /** Primary value (e.g. load %, or actual). */
  value: number;
  /** Optional reference value drawn as a faint track marker (e.g. 100% nominal). */
  reference?: number;
  /** Secondary caption under the label. */
  caption?: string;
}

interface BarGroupProps {
  items: BarItem[];
  /** Max scale; defaults to max(value, reference). Values above show clamped + label. */
  max?: number;
  /** Threshold above which a bar turns amber/red (overload). */
  warnAt?: number;
  dangerAt?: number;
  unit?: string;
}

/**
 * Horizontal bar group (self-made, no chart lib). Used for work-center load:
 * each bar is value vs an optional reference (nominal). Null-safe on empty data.
 */
export function BarGroup({
  items,
  max,
  warnAt = 90,
  dangerAt = 110,
  unit = "%",
}: BarGroupProps) {
  const scale =
    max ??
    Math.max(
      100,
      ...items.map((i) => Math.max(i.value, i.reference ?? 0)),
    );

  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => {
        const pct = scale > 0 ? Math.min(100, (item.value / scale) * 100) : 0;
        const tone =
          item.value >= dangerAt
            ? "bg-red-500"
            : item.value >= warnAt
              ? "bg-amber-500"
              : "bg-brand-accent";
        const refPct =
          item.reference != null && scale > 0
            ? Math.min(100, (item.reference / scale) * 100)
            : null;
        return (
          <div key={item.label}>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="truncate text-sm text-brand-navy">{item.label}</span>
              <span className="shrink-0 text-xs font-medium tabular-nums text-brand-slate">
                {Math.round(item.value)}
                {unit}
                {item.caption ? ` · ${item.caption}` : ""}
              </span>
            </div>
            <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={clsx("h-full rounded-full transition-all", tone)}
                style={{ width: `${pct}%` }}
              />
              {refPct != null && (
                <div
                  className="absolute top-0 h-full w-px bg-brand-navy/40"
                  style={{ left: `${refPct}%` }}
                  aria-hidden
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
