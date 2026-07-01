"use client";

import { useMemo } from "react";

interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  fill?: boolean;
}

/**
 * Minimal SVG line sparkline (no chart lib). Scales to the data range; flat
 * line for constant/empty data — never throws on empty input.
 */
export function Sparkline({
  values,
  width = 320,
  height = 56,
  color = "#38A3CC",
  fill = true,
}: SparklineProps) {
  const { line, area } = useMemo(() => {
    if (values.length === 0) {
      const mid = height / 2;
      return { line: `M0 ${mid} L${width} ${mid}`, area: "" };
    }
    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = max - min || 1;
    const stepX = values.length > 1 ? width / (values.length - 1) : width;
    const pad = 4;
    const usable = height - pad * 2;

    const points = values.map((v, i) => {
      const x = values.length > 1 ? i * stepX : width / 2;
      const y = pad + usable - ((v - min) / span) * usable;
      return [x, y] as const;
    });

    const linePath = points
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(" ");
    const areaPath =
      points.length > 0
        ? `${linePath} L${points[points.length - 1][0].toFixed(1)} ${height} L${points[0][0].toFixed(1)} ${height} Z`
        : "";
    return { line: linePath, area: areaPath };
  }, [values, width, height]);

  const gradId = useMemo(
    () => `spark-${Math.random().toString(36).slice(2, 9)}`,
    [],
  );

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="block"
      role="img"
    >
      {fill && area && (
        <>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gradId})`} />
        </>
      )}
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}
