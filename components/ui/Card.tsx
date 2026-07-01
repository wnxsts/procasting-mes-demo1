import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

/** White corporate card: thin border, soft shadow, rounded-xl. */
export function Card({ className, children, ...rest }: CardProps) {
  return (
    <div
      className={clsx(
        "rounded-xl border border-slate-200 bg-white shadow-sm",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function CardHeader({ title, action, className }: CardHeaderProps) {
  return (
    <div
      className={clsx(
        "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4",
        className,
      )}
    >
      <h3 className="text-sm font-semibold text-brand-navy">{title}</h3>
      {action}
    </div>
  );
}

export function CardBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={clsx("p-5", className)}>{children}</div>;
}
