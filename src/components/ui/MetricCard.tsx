"use client";

import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { TrendingUp, TrendingDown, Minus, ArrowUpRight } from "lucide-react";

export interface MetricTrend {
  value: string | number;
  label?: string;
  isPositive?: boolean | null;
}

export interface MetricCardProps {
  label: string;
  value: React.ReactNode;
  trend?: MetricTrend;
  icon?: LucideIcon;
  description?: React.ReactNode;
  variant?: "default" | "hero" | "gold" | "indigo" | "emerald" | "amber" | "rose";
  href?: string;
  sparkline?: number[];
  className?: string;
  onClick?: () => void;
}

function CardSparkline({ data, isHero }: { data: number[]; isHero: boolean }) {
  const pts = data.length >= 2 ? data : [12, 19, 15, 25, 21, 32];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const range = max - min || 1;
  const w = 68;
  const h = 30;
  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * w,
    y: h - 3 - ((v - min) / range) * (h - 6),
  }));

  let d = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${cx},${prev.y.toFixed(1)} ${cx},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
  }

  const stroke = isHero ? "#FAFAFA" : "currentColor";

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={cn("overflow-visible shrink-0", !isHero && "text-foreground/70")}>
      <path d={d} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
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
  href,
  sparkline,
  className,
  onClick,
}: MetricCardProps) {
  const isHero = variant === "hero";

  return (
    <div
      onClick={onClick}
      className={cn(
        "rounded-2xl border p-4 sm:p-5 transition-all font-sans flex flex-col justify-between shadow-card",
        isHero
          ? "hero-obsidian text-white"
          : "bg-card border-border text-foreground",
        onClick && "cursor-pointer hover:border-foreground/30 active:scale-[0.99]",
        className
      )}
    >
      {/* Top Row: Label + Icon / Circular Jump Arrow (Image 3 & 4) */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          {Icon && (
            <div
              className={cn(
                "w-8 h-8 rounded-xl flex items-center justify-center shrink-0",
                isHero
                  ? "bg-white/10 text-white"
                  : variant === "emerald"
                    ? "bg-success/10 text-success"
                    : variant === "amber"
                      ? "bg-warning/10 text-warning"
                      : variant === "rose"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-secondary text-foreground"
              )}
            >
              <Icon className="w-4 h-4" />
            </div>
          )}
          <span
            className={cn(
              "text-xs font-medium truncate",
              isHero ? "text-zinc-300" : "text-muted-foreground"
            )}
          >
            {label}
          </span>
        </div>

        {href ? (
          <Link
            href={href}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "w-7 h-7 rounded-full border flex items-center justify-center transition-colors shrink-0",
              isHero
                ? "border-white/15 bg-white/10 text-white hover:bg-white/20"
                : "border-border bg-background text-muted-foreground hover:text-foreground"
            )}
            aria-label={`Open ${label}`}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        ) : trend ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0",
              trend.isPositive === true && "bg-success/15 text-success",
              trend.isPositive === false && "bg-destructive/15 text-destructive",
              trend.isPositive === null && (isHero ? "bg-white/10 text-zinc-300" : "bg-secondary text-muted-foreground")
            )}
          >
            {trend.isPositive === true && <TrendingUp className="w-3 h-3" />}
            {trend.isPositive === false && <TrendingDown className="w-3 h-3" />}
            {trend.isPositive === null && <Minus className="w-3 h-3" />}
            <span>{trend.value}</span>
          </span>
        ) : null}
      </div>

      {/* Middle Value + Sparkline */}
      <div className="flex items-end justify-between gap-2">
        <div
          className={cn(
            "text-xl sm:text-2xl font-semibold tracking-[-0.025em] tabular-nums leading-tight truncate",
            isHero ? "text-white" : "text-foreground"
          )}
        >
          {value}
        </div>
        {sparkline && sparkline.length > 0 && (
          <CardSparkline data={sparkline} isHero={isHero} />
        )}
      </div>

      {/* Bottom Meta Row */}
      {(trend?.label || description) && (
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] pt-2.5 mt-2.5 border-t border-current/10">
          {trend?.label ? (
            <span className={cn(isHero ? "text-zinc-400" : "text-muted-foreground")}>
              {trend.label}
            </span>
          ) : (
            <span className={cn(isHero ? "text-zinc-400" : "text-muted-foreground")}>
              {description}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
