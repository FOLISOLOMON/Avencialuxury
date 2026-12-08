"use client";

import React, { useState } from "react";
import { cn, formatCurrency } from "@/lib/utils";

export interface TrendBucket {
  label: string;
  fullLabel: string;
  revenue: number;
  profit: number;
  orders: number;
}

interface AnimatedTrendChartProps {
  data: TrendBucket[];
  mode: "area" | "bars";
  height?: number;
  animKey?: string;
}

export function AnimatedTrendChart({
  data,
  mode,
  height = 230,
  animKey = "default",
}: AnimatedTrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.revenue, d.profit))
  );
  const hasAnyValue = data.some((d) => d.revenue > 0 || d.profit > 0);

  const w = 680;
  const h = height;
  const padX = 28;
  const padTop = 22;
  const padBottom = 30;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;

  const yTicks = [1, 0.75, 0.5, 0.25, 0];

  // Point coordinates for Area / Line mode
  const revPoints = data.map((d, i) => {
    const x =
      data.length <= 1
        ? padX + plotW / 2
        : padX + (i / (data.length - 1)) * plotW;
    const y = padTop + plotH - (d.revenue / maxVal) * plotH;
    return { x, y };
  });

  const profPoints = data.map((d, i) => {
    const x =
      data.length <= 1
        ? padX + plotW / 2
        : padX + (i / (data.length - 1)) * plotW;
    const y = padTop + plotH - (Math.max(0, d.profit) / maxVal) * plotH;
    return { x, y };
  });

  const buildSmoothLine = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x},${pts[0].y}`;
    let path = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const cx = ((prev.x + curr.x) / 2).toFixed(1);
      path += ` C ${cx},${prev.y.toFixed(1)} ${cx},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
    }
    return path;
  };

  const revLine = buildSmoothLine(revPoints);
  const profLine = buildSmoothLine(profPoints);
  const revArea =
    revPoints.length > 0
      ? `${revLine} L ${revPoints[revPoints.length - 1].x.toFixed(1)},${padTop + plotH} L ${revPoints[0].x.toFixed(1)},${padTop + plotH} Z`
      : "";

  const hoveredItem = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hoveredMargin =
    hoveredItem && hoveredItem.revenue > 0
      ? Math.round((hoveredItem.profit / hoveredItem.revenue) * 100)
      : 0;

  return (
    <div className="w-full relative select-none font-sans">
      {/* Legend & Interactive Hover Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs min-h-[28px]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-foreground" />
            Turnover
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Gross Profit
          </span>
        </div>

        {hoveredItem ? (
          <div className="inline-flex items-center gap-3 px-3 py-1 rounded-full bg-secondary border border-border text-[11px] tabular-nums animate-fade-up" style={{ animationDuration: "220ms" }}>
            <span className="font-semibold text-foreground">{hoveredItem.fullLabel}</span>
            <span className="text-muted-foreground">
              Rev <span className="font-semibold text-foreground">{formatCurrency(hoveredItem.revenue)}</span>
            </span>
            <span className="text-muted-foreground">
              Profit <span className="font-semibold text-emerald-500">{formatCurrency(hoveredItem.profit)}</span>
            </span>
            <span className="text-muted-foreground hidden sm:inline">
              {hoveredItem.orders} {hoveredItem.orders === 1 ? "order" : "orders"} ({hoveredMargin}%)
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground transition-opacity duration-200">
            Hover points or bars to inspect period figures
          </span>
        )}
      </div>

      {/* SVG Canvas */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full overflow-visible"
          style={{ height: `${height}px` }}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="avenciaRevGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.24" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Dashed Gridlines */}
          {yTicks.map((t) => {
            const y = padTop + plotH * (1 - t);
            return (
              <line
                key={t}
                x1={padX}
                y1={y}
                x2={w - padX}
                y2={y}
                stroke="currentColor"
                strokeOpacity={t === 0 ? 0.16 : 0.08}
                strokeDasharray={t === 0 ? undefined : "4 4"}
              />
            );
          })}

          {!hasAnyValue ? (
            <text
              x={w / 2}
              y={padTop + plotH / 2}
              textAnchor="middle"
              className="fill-muted-foreground text-xs"
            >
              No completed sales recorded in this period
            </text>
          ) : mode === "area" ? (
            <g key={`area-${animKey}`}>
              {/* Vertical Hover Crosshair */}
              {hoveredIdx !== null && revPoints[hoveredIdx] && (
                <line
                  x1={revPoints[hoveredIdx].x}
                  y1={padTop}
                  x2={revPoints[hoveredIdx].x}
                  y2={padTop + plotH}
                  stroke="currentColor"
                  strokeOpacity={0.28}
                  strokeDasharray="3 3"
                  className="transition-all duration-200"
                />
              )}

              {/* Area Fill (soft delayed rise) */}
              <path
                d={revArea}
                fill="url(#avenciaRevGrad)"
                className="text-foreground animate-area-reveal"
                style={{ animationDelay: "420ms" }}
              />

              {/* Smooth Drawn Revenue Line */}
              <path
                d={revLine}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="1"
                className="text-foreground animate-draw-line"
                style={{ animationDelay: "120ms" }}
              />

              {/* Smooth Drawn Gross Profit Line */}
              <path
                d={profLine}
                fill="none"
                stroke="#10B981"
                strokeWidth={2}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="1"
                className="animate-draw-line"
                style={{ animationDelay: "280ms" }}
              />

              {/* Interactive Hit Targets & Staggered Dots + Hover Halo */}
              {data.map((d, i) => {
                const rp = revPoints[i];
                const pp = profPoints[i];
                const isHovered = hoveredIdx === i;
                const sliceW = data.length > 0 ? plotW / data.length : plotW;
                const dotDelay = `${Math.min(380 + i * 45, 1100)}ms`;

                return (
                  <g key={`${d.label}-${i}`}>
                    <rect
                      x={rp.x - sliceW / 2}
                      y={padTop}
                      width={sliceW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(i)}
                    />
                    {isHovered && (
                      <circle
                        cx={rp.x}
                        cy={rp.y}
                        r={10}
                        fill="currentColor"
                        fillOpacity={0.14}
                        className="text-foreground transition-all duration-200 pointer-events-none"
                      />
                    )}
                    <circle
                      cx={rp.x}
                      cy={rp.y}
                      r={isHovered ? 5.5 : 3}
                      className="fill-foreground stroke-card stroke-2 transition-all duration-200 pointer-events-none animate-pop-dot"
                      style={{ animationDelay: dotDelay }}
                    />
                    <circle
                      cx={pp.x}
                      cy={pp.y}
                      r={isHovered ? 4.5 : 2.5}
                      fill="#10B981"
                      className="stroke-card stroke-2 transition-all duration-200 pointer-events-none animate-pop-dot"
                      style={{ animationDelay: `${Math.min(460 + i * 45, 1180)}ms` }}
                    />
                  </g>
                );
              })}
            </g>
          ) : (
            /* Grouped Pill Bars Mode (Left-to-Right Staggered Wave) */
            <g key={`bars-${animKey}`}>
              {data.map((d, i) => {
                const slotW = plotW / Math.max(1, data.length);
                const centerX = padX + slotW * i + slotW / 2;
                const barW = Math.min(18, Math.max(6, slotW * 0.28));
                const gap = 3;

                const revH = Math.max(d.revenue > 0 ? 4 : 0, (d.revenue / maxVal) * plotH);
                const profH = Math.max(
                  d.profit > 0 ? 4 : 0,
                  (Math.max(0, d.profit) / maxVal) * plotH
                );
                const isHovered = hoveredIdx === i;
                const revDelay = `${Math.min(100 + i * 55, 850)}ms`;
                const profDelay = `${Math.min(160 + i * 55, 910)}ms`;

                return (
                  <g
                    key={`${d.label}-${i}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                  >
                    <rect
                      x={centerX - slotW / 2}
                      y={padTop}
                      width={slotW}
                      height={plotH}
                      rx={8}
                      fill="currentColor"
                      fillOpacity={isHovered ? 0.06 : 0}
                      className="text-foreground transition-all duration-200"
                    />
                    <rect
                      x={centerX - barW - gap / 2}
                      y={padTop + plotH - revH}
                      width={barW}
                      height={revH}
                      rx={Math.min(6, barW / 2)}
                      className={cn(
                        "fill-foreground animate-bar-rise transition-opacity duration-200",
                        isHovered ? "opacity-100" : "opacity-90"
                      )}
                      style={{ animationDelay: revDelay }}
                    />
                    <rect
                      x={centerX + gap / 2}
                      y={padTop + plotH - profH}
                      width={barW}
                      height={profH}
                      rx={Math.min(6, barW / 2)}
                      fill="#10B981"
                      className={cn(
                        "animate-bar-rise transition-opacity duration-200",
                        isHovered ? "opacity-100" : "opacity-85"
                      )}
                      style={{ animationDelay: profDelay }}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* X-Axis Labels */}
          {data.map((d, i) => {
            if (data.length > 16 && i % Math.ceil(data.length / 8) !== 0 && i !== data.length - 1) {
              return null;
            }
            const x =
              mode === "area"
                ? data.length <= 1
                  ? padX + plotW / 2
                  : padX + (i / (data.length - 1)) * plotW
                : padX + (plotW / Math.max(1, data.length)) * i + plotW / Math.max(1, data.length) / 2;

            return (
              <text
                key={`lbl-${i}`}
                x={x}
                y={h - 6}
                textAnchor="middle"
                className={cn(
                  "text-[10px] font-medium transition-colors duration-200",
                  hoveredIdx === i ? "fill-foreground font-semibold" : "fill-muted-foreground"
                )}
              >
                {d.label}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  count?: number;
  color: string;
}

interface AnimatedDonutChartProps {
  slices: DonutSlice[];
  centerLabel: string;
  emptyMessage?: string;
  size?: number;
  animKey?: string;
}

export function AnimatedDonutChart({
  slices,
  centerLabel,
  emptyMessage = "No records for this period",
  size = 180,
  animKey = "default",
}: AnimatedDonutChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const cleanSlices = slices.filter((s) => s.value > 0);
  const total = cleanSlices.reduce((sum, s) => sum + s.value, 0);

  if (cleanSlices.length === 0 || total <= 0) {
    return (
      <div className="py-12 text-center text-muted-foreground animate-fade-up">
        <p className="text-xs">{emptyMessage}</p>
      </div>
    );
  }

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;

  const activeSlice = hoveredIdx !== null ? cleanSlices[hoveredIdx] : null;
  const activePct = activeSlice
    ? Math.round((activeSlice.value / total) * 100)
    : 100;

  return (
    <div key={animKey} className="flex flex-col sm:flex-row items-center gap-5 font-sans select-none">
      {/* Interactive Radial Donut with Sweep-In Animation */}
      <div
        className="relative shrink-0 flex items-center justify-center"
        style={{ width: size, height: size }}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.08}
            strokeWidth={18}
            className="text-foreground"
          />

          {cleanSlices.map((slice, idx) => {
            const fraction = slice.value / total;
            const dashLen = Math.max(2, fraction * circumference - 2);
            const dashOffset = -cumulativeFraction * circumference;
            cumulativeFraction += fraction;

            const isHovered = hoveredIdx === idx;
            const dimmed = hoveredIdx !== null && !isHovered;
            const dashTarget = `${dashLen.toFixed(2)} ${circumference.toFixed(2)}`;

            return (
              <circle
                key={`${slice.label}-${idx}`}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={isHovered ? 24 : 18}
                strokeDasharray={dashTarget}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                opacity={dimmed ? 0.35 : 1}
                onMouseEnter={() => setHoveredIdx(idx)}
                className="cursor-pointer animate-donut-sweep transition-[stroke-width,opacity] duration-300 ease-out"
                style={
                  {
                    "--dash-target": dashTarget,
                    animationDelay: `${120 + idx * 110}ms`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </svg>

        {/* Smooth Center Readout */}
        <div
          key={activeSlice ? activeSlice.label : "total"}
          className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none animate-fade-up"
          style={{ animationDuration: "240ms" }}
        >
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground truncate max-w-[105px]">
            {activeSlice ? activeSlice.label : centerLabel}
          </span>
          <span className="text-sm font-semibold text-foreground tabular-nums mt-0.5 truncate max-w-[115px]">
            {formatCurrency(activeSlice ? activeSlice.value : total)}
          </span>
          {activeSlice && (
            <span className="text-[10px] font-semibold text-emerald-500 mt-0.5 tabular-nums">
              {activePct}% share
            </span>
          )}
        </div>
      </div>

      {/* Cascading Interactive Legend */}
      <div className="flex-1 w-full space-y-2 min-w-0">
        {cleanSlices.map((slice, idx) => {
          const pct = Math.round((slice.value / total) * 100);
          const isHovered = hoveredIdx === idx;

          return (
            <div
              key={`legend-${slice.label}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={cn(
                "flex items-center justify-between gap-2 p-2 rounded-xl border transition-all duration-200 cursor-pointer text-xs animate-fade-up",
                isHovered
                  ? "bg-secondary border-foreground/25 scale-[1.01]"
                  : "bg-secondary/35 border-border/60 hover:bg-secondary/60"
              )}
              style={{
                animationDelay: `${160 + idx * 70}ms`,
                animationDuration: "550ms",
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="font-medium text-foreground truncate">
                  {slice.label}
                </span>
                {typeof slice.count === "number" && (
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    ({slice.count})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-semibold text-foreground">
                  {formatCurrency(slice.value)}
                </span>
                <span className="text-[11px] font-medium text-muted-foreground w-9 text-right">
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface ProfitabilityWaterfallProps {
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  animKey?: string;
}

export function ProfitabilityWaterfall({
  revenue,
  cogs,
  grossProfit,
  expenses,
  netProfit,
  animKey = "default",
}: ProfitabilityWaterfallProps) {
  const base = Math.max(1, revenue, cogs, Math.abs(grossProfit), expenses, Math.abs(netProfit));

  const rows = [
    {
      label: "Turnover (Revenue)",
      amount: revenue,
      pct: revenue > 0 ? 100 : 0,
      barClass: "bg-foreground",
      valueClass: "text-foreground",
    },
    {
      label: "FIFO Cost of Goods Sold",
      amount: cogs,
      pct: revenue > 0 ? Math.round((cogs / revenue) * 100) : 0,
      barClass: "bg-zinc-400 dark:bg-zinc-600",
      valueClass: "text-muted-foreground",
    },
    {
      label: "Gross Profit",
      amount: grossProfit,
      pct: revenue > 0 ? Math.round((grossProfit / revenue) * 100) : 0,
      barClass: "bg-emerald-500",
      valueClass: "text-emerald-500",
    },
    {
      label: "Operating Expenses",
      amount: expenses,
      pct: revenue > 0 ? Math.round((expenses / revenue) * 100) : 0,
      barClass: "bg-rose-500",
      valueClass: expenses > 0 ? "text-rose-500" : "text-muted-foreground",
    },
    {
      label: "Net Realized Profit",
      amount: netProfit,
      pct: revenue > 0 ? Math.round((netProfit / revenue) * 100) : 0,
      barClass: netProfit >= 0 ? "bg-foreground" : "bg-rose-500",
      valueClass: netProfit >= 0 ? "text-foreground" : "text-rose-500",
    },
  ];

  return (
    <div key={animKey} className="space-y-3.5 font-sans">
      {rows.map((row, idx) => {
        const widthPct =
          revenue <= 0 && row.amount === 0
            ? 0
            : Math.min(100, Math.max(row.amount !== 0 ? 3 : 0, (Math.abs(row.amount) / base) * 100));

        return (
          <div
            key={row.label}
            className="space-y-1.5 animate-fade-up"
            style={{
              animationDelay: `${60 + idx * 80}ms`,
              animationDuration: "550ms",
            }}
          >
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-medium text-foreground truncate">{row.label}</span>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className={cn("font-semibold", row.valueClass)}>
                  {formatCurrency(row.amount)}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-secondary border border-border/70 text-muted-foreground w-12 text-center">
                  {row.pct}%
                </span>
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className={cn("h-full rounded-full animate-bar-grow-x", row.barClass)}
                style={{
                  width: `${widthPct}%`,
                  animationDelay: `${120 + idx * 120}ms`,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
