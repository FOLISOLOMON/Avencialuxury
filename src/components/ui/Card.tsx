"use client";

import React from "react";
import { cn } from "@/lib/utils";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated" | "outline" | "interactive" | "hero";
  padding?: "none" | "sm" | "md" | "lg";
}

export function Card({
  className,
  variant = "default",
  padding = "md",
  children,
  ...props
}: CardProps) {
  const variantStyles = {
    default: "bg-card border border-border/80 shadow-[0_2px_12px_-4px_rgba(69,30,45,0.06)] text-foreground",
    elevated: "bg-card-elevated border border-border shadow-card text-foreground",
    outline: "bg-transparent border border-border text-foreground",
    interactive:
      "bg-card border border-border/80 shadow-[0_2px_12px_-4px_rgba(69,30,45,0.06)] hover:border-champagne/60 hover:shadow-card cursor-pointer transition-all duration-150 active:scale-[0.99] text-foreground",
    hero:
      "bg-[#451E2D] border border-[#5A2A3D] text-[#F3EBDD] shadow-[0_10px_28px_-8px_rgba(69,30,45,0.45)]",
  };

  const paddingStyles = {
    none: "p-0",
    sm: "p-3.5",
    md: "p-4 sm:p-5",
    lg: "p-5 sm:p-6",
  };

  return (
    <div
      className={cn("rounded-2xl", variantStyles[variant], paddingStyles[padding], className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex items-center justify-between gap-3 pb-3 border-b border-border/50", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn("font-display text-sm font-bold tracking-tight text-foreground", className)}
      {...props}
    >
      {children}
    </h3>
  );
}
