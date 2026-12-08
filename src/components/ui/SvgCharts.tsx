"use client";

import React, { useState } from "react";
import { cn, formatCurrency } from "@/lib/utils";

// 1. MINI SPARKLINE
export interface SparklineProps {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
  className?: string;
}

export function MiniSparkline({
  data,
  color = "hsl(var(--primary))",
  height = 32,
  width = 90,
  className,
}: SparklineProps) {
  if (!data || data.length < 2) {
    return <div style={{ height, width }} className={cn("opacity-20 bg-muted/40 rounded", className)} />;
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const padding = 2;
  const effectiveHeight = height - padding * 2;
  const step = width / (data.length - 1);

  const points = data
    .map((val, idx) => {
      const x = idx * step;
      const y = height - padding - ((val - min) / range) * effectiveHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={width} height={height} className={cn("overflow-visible", className)}>
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

// 2. TREND BAR CHART
export interface BarDataPoint {
  label: string;
  value: number;
  subValue?: number;
}

export interface TrendBarChartProps {
  data: BarDataPoint[];
  height?: number;
  currency?: string;
  barColor?: string;
  className?: string;
}

export function TrendBarChart({
  data,
  height = 140,
  currency = "GHS",
  barColor = "hsl(var(--primary))",
  className,
}: TrendBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-32 text-xs text-muted-foreground border border-dashed border-border rounded-lg">
        No sales data in this period
      </div>
    );
  }

  const values = data.map((d) => d.value);
  const max = Math.max(...values, 1);

  return (
    <div className={cn("w-full space-y-2 select-none", className)}>
      <div className="relative flex items-end justify-between gap-1 sm:gap-2 pt-6" style={{ height }}>
        {data.map((item, idx) => {
          const pct = Math.max(4, Math.round((item.value / max) * 100));
          const isHovered = hoveredIdx === idx;

          return (
            <div
              key={idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="relative flex-1 flex flex-col items-center h-full justify-end group cursor-pointer"
            >
              {/* Tooltip */}
              {isHovered && (
                <div className="absolute -top-7 z-20 px-2 py-1 text-[11px] font-bold rounded bg-foreground text-background whitespace-nowrap shadow-md pointer-events-none animate-fade-in">
                  {formatCurrency(item.value, currency)}
                </div>
              )}

              {/* Bar */}
              <div
                style={{ height: `${pct}%`, backgroundColor: barColor }}
                className={cn(
                  "w-full max-w-[28px] rounded-t-sm transition-all duration-150",
                  isHovered ? "brightness-110 scale-x-105" : "opacity-90 hover:opacity-100"
                )}
              />

              {/* X label */}
              <span className="text-[10px] text-muted-foreground font-medium mt-1 truncate max-w-full text-center">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 3. DONUT / BREAKDOWN CHART
export interface DonutItem {
  label: string;
  value: number;
  color: string;
}

export interface DonutChartProps {
  data: DonutItem[];
  totalLabel?: string;
  currency?: string;
  size?: number;
}

export function DonutChart({
  data,
  totalLabel = "Total",
  currency = "GHS",
  size = 140,
}: DonutChartProps) {
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (total === 0) {
    return <div className="text-xs text-muted-foreground py-4">No breakdown data</div>;
  }

  const radius = 42;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;

  let accumulatedPercent = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          {data.map((item, idx) => {
            const pct = item.value / total;
            const strokeDasharray = `${pct * circumference} ${circumference}`;
            const strokeDashoffset = -accumulatedPercent * circumference;
            accumulatedPercent += pct;

            return (
              <circle
                key={idx}
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={strokeWidth}
                strokeDasharray={strokeDasharray}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-300"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">{totalLabel}</span>
          <span className="text-xs font-semibold font-display text-foreground tabular-nums">
            {formatCurrency(total, currency)}
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="flex-1 w-full space-y-1.5 text-xs">
        {data.map((item, idx) => {
          const pct = Math.round((item.value / total) * 100);
          return (
            <div key={idx} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 truncate">
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                <span className="truncate text-foreground font-medium">{item.label}</span>
              </div>
              <div className="flex items-center gap-2 font-bold tabular-nums">
                <span className="text-muted-foreground text-[11px]">{pct}%</span>
                <span className="text-foreground">{formatCurrency(item.value, currency)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 4. MONOCHROME BAR CHART (Image 3 Chunky Rounded Bars w/ Satin Sheen & Peak Highlight)
export function MonochromeBarChart({
  data,
  height = 200,
  currency = "GHS",
  className,
}: {
  data: BarDataPoint[];
  height?: number;
  currency?: string;
  className?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-44 text-xs text-muted-foreground border border-dashed border-border rounded-2xl">
        No trend data for this period
      </div>
    );
  }

  const values = data.map((d) => d.value);
  const max = Math.max(...values, 1);
  const peakIdx = values.indexOf(Math.max(...values));

  return (
    <div className={cn("w-full select-none", className)}>
      <div className="relative flex items-end justify-between gap-2 sm:gap-4 pt-8 px-1" style={{ height }}>
        {data.map((item, idx) => {
          const pct = Math.max(8, Math.round((item.value / max) * 100));
          const isHovered = hoveredIdx === idx;
          const isPeak = idx === peakIdx;

          return (
            <div
              key={idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="relative flex-1 flex flex-col items-center h-full justify-end group cursor-pointer"
            >
              {(isHovered || (hoveredIdx === null && isPeak)) && (
                <div className="absolute -top-1 z-20 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#141417] dark:bg-white text-white dark:text-[#09090B] whitespace-nowrap shadow-floating pointer-events-none">
                  {formatCurrency(item.value, currency)}
                </div>
              )}

              <div
                style={{
                  height: `${pct}%`,
                  backgroundImage: isPeak
                    ? "none"
                    : "repeating-linear-gradient(135deg, transparent, transparent 6px, rgba(255,255,255,0.06) 6px, rgba(255,255,255,0.06) 12px)",
                }}
                className={cn(
                  "w-full max-w-[40px] rounded-2xl transition-all duration-200",
                  isPeak
                    ? "bg-muted-foreground/45 dark:bg-zinc-600"
                    : "bg-[#141417] dark:bg-zinc-200",
                  isHovered && "opacity-90 scale-[1.03]"
                )}
              />

              <span className="text-[11px] text-muted-foreground font-medium mt-2 truncate max-w-full text-center">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 5. GROUPED PILL BAR CHART (Image 2 & Image 4 Paired Rounded Bars)
export interface GroupedBarPoint {
  label: string;
  primary: number;
  secondary: number;
}

export function GroupedPillBarChart({
  data,
  height = 200,
  primaryLabel = "Revenue",
  secondaryLabel = "Expenses",
  currency = "GHS",
  className,
}: {
  data: GroupedBarPoint[];
  height?: number;
  primaryLabel?: string;
  secondaryLabel?: string;
  currency?: string;
  className?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-44 text-xs text-muted-foreground border border-dashed border-border rounded-2xl">
        No comparison data available
      </div>
    );
  }

  const max = Math.max(...data.flatMap((d) => [d.primary, d.secondary]), 1);

  return (
    <div className={cn("w-full space-y-3 select-none", className)}>
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-foreground" />
          <span className="font-medium text-foreground">{primaryLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-muted-foreground/40" />
          <span>{secondaryLabel}</span>
        </span>
      </div>

      <div className="relative flex items-end justify-between gap-2 sm:gap-3 pt-8" style={{ height }}>
        {data.map((item, idx) => {
          const pPct = Math.max(6, Math.round((item.primary / max) * 100));
          const sPct = Math.max(6, Math.round((item.secondary / max) * 100));
          const isHovered = hoveredIdx === idx;

          return (
            <div
              key={idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="relative flex-1 flex flex-col items-center h-full justify-end cursor-pointer"
            >
              {isHovered && (
                <div className="absolute -top-2 z-20 px-3 py-1.5 rounded-xl bg-[#141417] text-white text-[10px] font-medium whitespace-nowrap shadow-floating pointer-events-none space-y-0.5">
                  <div>{primaryLabel}: <strong className="tabular-nums">{formatCurrency(item.primary, currency)}</strong></div>
                  <div className="text-zinc-300">{secondaryLabel}: <strong className="tabular-nums">{formatCurrency(item.secondary, currency)}</strong></div>
                </div>
              )}

              <div className="flex items-end gap-1 h-full w-full justify-center">
                <div
                  style={{ height: `${pPct}%` }}
                  className="w-3 sm:w-4 rounded-full bg-foreground transition-all duration-200"
                />
                <div
                  style={{ height: `${sPct}%` }}
                  className="w-3 sm:w-4 rounded-full bg-muted-foreground/30 transition-all duration-200"
                />
              </div>

              <span className="text-[11px] text-muted-foreground font-medium mt-2 truncate max-w-full text-center">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 6. CONCENTRIC MULTI-RING CHART (Image 2 Radial Category Breakdown)
export function ConcentricRingChart({
  data,
  centerValue,
  centerLabel = "Total",
  size = 156,
}: {
  data: DonutItem[];
  centerValue: string;
  centerLabel?: string;
  size?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const top3 = data.slice(0, 3);
  const radii = [56, 42, 28];

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
          {top3.map((item, idx) => {
            const r = radii[idx];
            const c = 2 * Math.PI * r;
            const pct = Math.min(0.92, Math.max(0.08, item.value / total));
            const dash = `${(pct * c).toFixed(1)} ${c.toFixed(1)}`;
            return (
              <g key={idx}>
                <circle
                  cx="70"
                  cy="70"
                  r={r}
                  fill="none"
                  stroke="currentColor"
                  className="text-muted/60"
                  strokeWidth="9"
                />
                <circle
                  cx="70"
                  cy="70"
                  r={r}
                  fill="none"
                  stroke={item.color}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={dash}
                />
              </g>
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-sm font-bold text-foreground tabular-nums leading-tight">{centerValue}</span>
          <span className="text-[10px] text-muted-foreground">{centerLabel}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2 text-xs">
        {data.slice(0, 4).map((item, idx) => {
          const pct = Math.round((item.value / total) * 100);
          return (
            <div key={idx} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                <span className="truncate text-foreground font-medium">{item.label}</span>
              </div>
              <span className="font-semibold text-muted-foreground tabular-nums">{pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 7. MINI PROGRESS RING (Image 3 65% Completion Ring)
export function MiniProgressRing({
  percent,
  size = 56,
}: {
  percent: number;
  size?: number;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 22;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="relative flex-shrink-0 flex items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 56 56" className="w-full h-full -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" className="text-muted" strokeWidth="5.5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-foreground transition-all duration-300"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute text-[11px] font-bold text-foreground tabular-nums">{clamped}%</span>
    </div>
  );
}
