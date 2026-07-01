"use client";

import { clsx } from "clsx";
import type { ReactNode } from "react";
import { EmptyState } from "./EmptyState";
import { Spinner } from "./Spinner";

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Render cell content. */
  cell: (row: T) => ReactNode;
  /** Right-align numeric columns. */
  align?: "left" | "right" | "center";
  /** Hide on narrow screens (becomes part of the card label set instead). */
  className?: string;
}

interface TableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
}

const ALIGN: Record<NonNullable<Column<unknown>["align"]>, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/**
 * Responsive table. On >=sm renders a real table; on narrow screens collapses
 * each row into a label/value card so it never overflows on mobile.
 */
export function Table<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  empty,
  onRowClick,
}: TableProps<T>) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Spinner size={24} />
      </div>
    );
  }
  if (rows.length === 0) {
    return <>{empty ?? <EmptyState />}</>;
  }

  return (
    <div>
      {/* Desktop / tablet table */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={clsx(
                    "px-4 py-3 text-xs font-semibold uppercase tracking-wide text-brand-slate",
                    ALIGN[c.align ?? "left"],
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={clsx(
                  "border-b border-slate-100 last:border-0",
                  onRowClick && "cursor-pointer hover:bg-surface-muted",
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={clsx("px-4 py-3 text-brand-navy", ALIGN[c.align ?? "left"])}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="flex flex-col gap-3 sm:hidden">
        {rows.map((row) => (
          <div
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={clsx(
              "rounded-lg border border-slate-200 bg-white p-3",
              onRowClick && "cursor-pointer active:bg-surface-muted",
            )}
          >
            {columns.map((c) => (
              <div key={c.key} className="flex items-start justify-between gap-3 py-1">
                <span className="text-xs font-medium text-brand-slate">{c.header}</span>
                <span className="text-right text-sm text-brand-navy">{c.cell(row)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
