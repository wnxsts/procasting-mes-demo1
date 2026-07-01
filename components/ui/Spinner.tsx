"use client";

import { clsx } from "clsx";

interface SpinnerProps {
  size?: number;
  className?: string;
}

/** Lightweight CSS spinner using brand accent. */
export function Spinner({ size = 20, className }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label="Загрузка"
      className={clsx(
        "inline-block animate-spin rounded-full border-2 border-brand-accent/30 border-t-brand-accent",
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}
