"use client";

import { useMemo } from "react";

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

interface DonutProps {
  data: DonutSlice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}

/**
 * Lightweight self-made SVG donut (no chart libs). Renders proportional arcs;
 * null-safe — an all-zero dataset shows a neutral ring.
 */
export function Donut({
  data,
  size = 168,
  thickness = 26,
  centerLabel,
  centerValue,
}: DonutProps) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const radius = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    if (total <= 0) return [];
    let offset = 0;
    return data
      .filter((d) => d.value > 0)
      .map((d) => {
        const fraction = d.value / total;
        const dash = fraction * circumference;
        const seg = {
          color: d.color,
          dashArray: `${dash} ${circumference - dash}`,
          dashOffset: -offset,
        };
        offset += dash;
        return seg;
      });
  }, [data, total, circumference]);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img">
      {/* Track */}
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill="none"
        stroke="#EEF1F5"
        strokeWidth={thickness}
      />
      {segments.map((s, i) => (
        <circle
          key={i}
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={s.color}
          strokeWidth={thickness}
          strokeDasharray={s.dashArray}
          strokeDashoffset={s.dashOffset}
          strokeLinecap="butt"
          transform={`rotate(-90 ${cx} ${cy})`}
        />
      ))}
      {(centerValue || centerLabel) && (
        <g>
          {centerValue && (
            <text
              x={cx}
              y={centerLabel ? cy - 2 : cy + 5}
              textAnchor="middle"
              className="fill-brand-navy"
              style={{ fontSize: 24, fontWeight: 600 }}
            >
              {centerValue}
            </text>
          )}
          {centerLabel && (
            <text
              x={cx}
              y={cy + 16}
              textAnchor="middle"
              className="fill-brand-slate"
              style={{ fontSize: 11 }}
            >
              {centerLabel}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
