import { clsx } from "clsx";
import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface EmptyStateProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title = "Нет данных",
  description,
  icon: Icon = Inbox,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={clsx(
        "flex flex-col items-center justify-center gap-2 px-6 py-12 text-center",
        className,
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-brand-slate">
        <Icon size={22} />
      </div>
      <p className="text-sm font-medium text-brand-navy">{title}</p>
      {description && <p className="max-w-xs text-xs text-brand-slate">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
