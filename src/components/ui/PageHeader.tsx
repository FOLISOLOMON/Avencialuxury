"use client";

import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ArrowLeft } from "lucide-react";

export interface PageHeaderProps {
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  icon?: any;
  action?: React.ReactNode;
  actions?: React.ReactNode;
  backLink?: { href: string; label: string };
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  badge,
  icon: Icon,
  action,
  actions,
  backLink,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-6 font-sans", className)}>
      <div>
        {backLink && (
          <Link
            href={backLink.href}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground hover:text-[#7A6234] dark:hover:text-[#D8C49B] transition-colors bg-card px-3.5 py-2 rounded-xl border border-border shadow-xs mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#B69A65]" />
            <span>{backLink.label}</span>
          </Link>
        )}
        <div className="flex items-center gap-2.5">
          {Icon && (
            <div className="p-2 rounded-xl bg-[#451E2D] text-[#B69A65] border border-[#451E2D]/20 shadow-xs">
              <Icon className="w-5 h-5" />
            </div>
          )}
          {title && (
            <h2 className="text-lg md:text-xl font-bold text-foreground tracking-tight flex items-center gap-2">
              {title}
              {badge}
            </h2>
          )}
        </div>
        {subtitle && (
          <p className="text-xs text-muted-foreground font-medium mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
      {(action || actions) && (
        <div className="flex items-center gap-2 shrink-0">
          {action}
          {actions}
        </div>
      )}
    </div>
  );
}
