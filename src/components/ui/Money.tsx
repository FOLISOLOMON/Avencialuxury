"use client";

import React from "react";
import { cn, formatCurrency } from "@/lib/utils";

export interface MoneyProps extends React.HTMLAttributes<HTMLSpanElement> {
  amount: number | string | null | undefined;
  currency?: string;
  showSign?: boolean;
  colored?: boolean;
  size?: "sm" | "md" | "lg" | "xl" | "hero";
}

export function Money({
  amount,
  currency = "GHS",
  showSign = false,
  colored = false,
  size = "md",
  className,
  ...props
}: MoneyProps) {
  const num = typeof amount === "number" ? amount : parseFloat(String(amount || 0));
  const isPositive = num > 0;
  const isNegative = num < 0;

  const sizeClasses = {
    sm: "text-xs font-medium",
    md: "text-sm font-semibold",
    lg: "text-base font-semibold tracking-tight",
    xl: "text-xl sm:text-2xl font-semibold tracking-[-0.025em]",
    hero: "text-2xl sm:text-3xl font-semibold tracking-[-0.03em]",
  };

  const colorClass = colored
    ? isPositive
      ? "text-success"
      : isNegative
      ? "text-destructive"
      : "text-foreground"
    : "text-foreground";

  const formatted = formatCurrency(Math.abs(num), currency);
  const sign = showSign ? (isPositive ? "+" : isNegative ? "-" : "") : isNegative ? "-" : "";

  return (
    <span
      className={cn("tabular-nums inline-block select-all", sizeClasses[size], colorClass, className)}
      {...props}
    >
      {sign}
      {formatted}
    </span>
  );
}
