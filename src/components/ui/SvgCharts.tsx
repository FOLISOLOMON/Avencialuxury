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
                <div className="absolute -top-8 z-20 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#451E2D] text-[#F3EBDD] whitespace-nowrap shadow-md pointer-events-none animate-fade-in">
                  {formatCurrency(item.value, currency)}
                </div>
              )}

              {/* Bar */}
              <div
                style={{ height: `${pct}%`, backgroundColor: barColor }}
                className={cn(
                  "w-full max-w-[28px] rounded-t-lg transition-all duration-150",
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
          <span className="text-xs font-black font-display text-foreground tabular-nums">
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

// 4. SMOOTH CHAMPAGNE AREA CURVE CHART (Reference Revenue Overview)
export interface AreaCurvePoint {
  label: string;
  value: number;
}

export interface AreaCurveChartProps {
  data: AreaCurvePoint[];
  height?: number;
  currency?: string;
  isCurrency?: boolean;
  strokeColor?: string;
  className?: string;
}

export function AreaCurveChart({
  data,
  height = 190,
  currency = "GHS",
  isCurrency = true,
  strokeColor = "#B69A65",
  className,
}: AreaCurveChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-44 text-xs text-muted-foreground border border-dashed border-border rounded-2xl">
        No activity in this period
      </div>
    );
  }

  const pts = data.length === 1 ? [data[0], data[0]] : data;
  const max = Math.max(...pts.map((p) => p.value), 1);
  const w = 560;
  const h = height;
  const padX = 16;
  const padTop = 26;
  const padBottom = 14;
  const usableW = w - padX * 2;
  const usableH = h - padTop - padBottom;

  const coords = pts.map((p, i) => ({
    x: padX + (i / (pts.length - 1)) * usableW,
    y: padTop + usableH - (p.value / max) * usableH,
    label: p.label,
    value: p.value,
  }));

  let lineD = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    lineD += ` C ${cx},${prev.y.toFixed(1)} ${cx},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
  }
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)},${(h - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)},${(h - padBottom).toFixed(1)} Z`;

  const peakIdx = coords.reduce((best, c, i) => (c.value > coords[best].value ? i : best), 0);
  const focusIdx = activeIdx !== null ? activeIdx : peakIdx;
  const focusPt = coords[focusIdx];

  return (
    <div className={cn("w-full space-y-2 select-none", className)}>
      <div className="relative w-full" style={{ height }}>
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="avencia-area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0.25, 0.5, 0.75, 1].map((t, i) => {
            const gy = padTop + usableH * (1 - t);
            return (
              <line
                key={i}
                x1={padX}
                y1={gy}
                x2={w - padX}
                y2={gy}
                stroke="hsl(var(--border))"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            );
          })}

          <path d={areaD} fill="url(#avencia-area-grad)" />
          <path d={lineD} fill="none" stroke={strokeColor} strokeWidth="2.5" strokeLinecap="round" />

          {focusPt && (
            <>
              <line
                x1={focusPt.x}
                y1={focusPt.y}
                x2={focusPt.x}
                y2={h - padBottom}
                stroke={strokeColor}
                strokeDasharray="3 3"
                strokeWidth="1.2"
              />
              <circle cx={focusPt.x} cy={focusPt.y} r="5" fill="#451E2D" stroke={strokeColor} strokeWidth="2.5" />
            </>
          )}

          {coords.map((pt, i) => (
            <rect
              key={i}
              x={Math.max(0, pt.x - usableW / Math.max(coords.length * 2, 2))}
              y={0}
              width={usableW / Math.max(coords.length - 1, 1)}
              height={h}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setActiveIdx(i)}
              onMouseLeave={() => setActiveIdx(null)}
            />
          ))}
        </svg>

        {focusPt && (
          <div
            style={{ left: `${Math.min(86, Math.max(14, (focusPt.x / w) * 100))}%`, top: 0 }}
            className="absolute -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#451E2D] text-[#F3EBDD] text-[11px] font-bold shadow-md pointer-events-none whitespace-nowrap"
          >
            {isCurrency ? formatCurrency(focusPt.value, currency) : `${focusPt.value} orders`}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between px-2 text-[10px] text-muted-foreground font-medium">
        {data.length <= 7
          ? data.map((d, i) => (
              <span key={i} className="truncate">
                {d.label}
              </span>
            ))
          : [data[0], data[Math.floor(data.length / 2)], data[data.length - 1]].map((d, i) => (
              <span key={i}>{d.label}</span>
            ))}
      </div>
    </div>
  );
}
