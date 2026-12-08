"use client";

import React from "react";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { TrendingUp, TrendingDown, Minus, MoreVertical } from "lucide-react";

export interface MetricTrend {
  value: string | number;
  label?: string;
  isPositive?: boolean | null;
}

export interface MetricCardProps {
  label: string;
  value: string | number;
  trend?: MetricTrend;
  icon?: LucideIcon;
  description?: string;
  variant?: "default" | "hero" | "gold" | "indigo" | "emerald" | "amber" | "rose";
  sparkline?: number[];
  className?: string;
  onClick?: () => void;
}

function CardSparkline({ data, isHero }: { data: number[]; isHero: boolean }) {
  const pts = data.length >= 2 ? data : [10, 18, 14, 24, 19, 30];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const range = max - min || 1;
  const w = 78;
  const h = 34;
  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * w,
    y: h - 4 - ((v - min) / range) * (h - 8),
  }));

  let d = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${cx},${prev.y.toFixed(1)} ${cx},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
  }
  const areaD = `${d} L ${w},${h} L 0,${h} Z`;
  const strokeColor = isHero ? "#B69A65" : "#B78A83";
  const gradId = isHero ? "spark-hero" : "spark-ivory";

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible shrink-0">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`} />
      <path d={d} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function MetricCard({
  label,
  value,
  trend,
  icon: Icon,
  description,
  variant = "default",
  sparkline,
  className,
  onClick,
}: MetricCardProps) {
  const isHero = variant === "hero";

  return (
    <div
      onClick={onClick}
      className={cn(
        "rounded-2xl border p-4 sm:p-5 transition-all font-sans flex flex-col justify-between",
        isHero
          ? "bg-[#451E2D] border-[#5A2A3D] text-[#F3EBDD] shadow-[0_12px_28px_-10px_rgba(69,30,45,0.5)]"
          : "bg-card border-border/80 text-foreground shadow-[0_2px_12px_-4px_rgba(69,30,45,0.06)]",
        onClick &&
          (isHero
            ? "cursor-pointer hover:bg-[#2F131E] active:scale-[0.99]"
            : "cursor-pointer hover:border-champagne/60 active:scale-[0.99]"),
        className
      )}
    >
      {/* Top Row: Icon Chip + Overflow Dot */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div
          className={cn(
            "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
            isHero
              ? "bg-[#B69A65]/18 text-[#B69A65]"
              : variant === "rose"
                ? "bg-[#B78A83]/15 text-[#8A5A53]"
                : "bg-secondary text-[#451E2D] dark:text-[#B69A65]"
          )}
        >
          {Icon && <Icon className="w-4 h-4" />}
        </div>
        <MoreVertical
          className={cn(
            "w-4 h-4",
            isHero ? "text-[#F3EBDD]/40" : "text-muted-foreground/40"
          )}
        />
      </div>

      {/* Label + Metric Value + Mini Sparkline */}
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div
            className={cn(
              "text-xs font-medium truncate",
              isHero ? "text-[#F3EBDD]/75" : "text-muted-foreground"
            )}
          >
            {label}
          </div>
          <div
            className={cn(
              "text-xl sm:text-2xl font-bold tracking-tight tabular-nums leading-tight truncate",
              isHero ? "text-[#F3EBDD]" : "text-foreground"
            )}
          >
            {value}
          </div>
        </div>
        {sparkline && sparkline.length > 0 && (
          <CardSparkline data={sparkline} isHero={isHero} />
        )}
      </div>

      {/* Trend / Description */}
      {(trend || description) && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs pt-2.5 mt-2 border-t border-current/10">
          {trend && (
            <span
              className={cn(
                "inline-flex items-center gap-1 font-semibold text-xs",
                isHero
                  ? trend.isPositive === false
                    ? "text-[#E6A4A4]"
                    : "text-[#7ED4A8]"
                  : trend.isPositive === true
                    ? "text-success"
                    : trend.isPositive === false
                      ? "text-destructive"
                      : "text-muted-foreground"
              )}
            >
              {trend.isPositive === true && <TrendingUp className="w-3.5 h-3.5" />}
              {trend.isPositive === false && <TrendingDown className="w-3.5 h-3.5" />}
              {trend.isPositive === null && <Minus className="w-3.5 h-3.5" />}
              <span>{trend.value}</span>
            </span>
          )}

          {trend?.label && (
            <span
              className={cn(
                "text-xs font-normal",
                isHero ? "text-[#F3EBDD]/65" : "text-muted-foreground"
              )}
            >
              {trend.label}
            </span>
          )}

          {!trend && description && (
            <span
              className={cn(
                "text-xs font-normal truncate",
                isHero ? "text-[#F3EBDD]/65" : "text-muted-foreground"
              )}
            >
              {description}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
