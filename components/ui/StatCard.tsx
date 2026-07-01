"use client";

import { clsx } from "clsx";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "default" | "accent" | "success" | "danger" | "warning";

interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  hint?: ReactNode;
  onClick?: () => void;
  loading?: boolean;
}

const ICON_TONE: Record<Tone, string> = {
  default: "bg-slate-100 text-brand-slate",
  accent: "bg-brand-accent/10 text-brand-accent",
  success: "bg-green-50 text-green-600",
  danger: "bg-red-50 text-red-600",
  warning: "bg-amber-50 text-amber-600",
};

const VALUE_TONE: Record<Tone, string> = {
  default: "text-brand-navy",
  accent: "text-brand-navy",
  success: "text-green-700",
  danger: "text-red-600",
  warning: "text-amber-700",
};

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = "default",
  hint,
  onClick,
  loading = false,
}: StatCardProps) {
  const clickable = typeof onClick === "function";
  const Wrapper = clickable ? "button" : "div";
  return (
    <Wrapper
      type={clickable ? "button" : undefined}
      onClick={onClick}
      className={clsx(
        "flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm",
        clickable &&
          "transition-colors hover:border-brand-accent/50 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40",
      )}
    >
      {Icon && (
        <div
          className={clsx(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
            ICON_TONE[tone],
          )}
        >
          <Icon size={20} />
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-brand-slate">{label}</p>
        <p className={clsx("mt-0.5 text-2xl font-semibold tabular-nums", VALUE_TONE[tone])}>
          {loading ? "—" : value}
        </p>
        {hint && <p className="mt-0.5 truncate text-xs text-brand-slate">{hint}</p>}
      </div>
    </Wrapper>
  );
}
