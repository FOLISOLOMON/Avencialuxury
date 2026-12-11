"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ArrowUpRight, Tag, X } from "lucide-react";
import { useQuickPrice } from "./QuickPriceProvider";
import { QuickPriceView } from "./QuickPriceView";

export function QuickPriceOverlay() {
  const { isOpen, close } = useQuickPrice();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, close]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 pt-6 sm:pt-14 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Price Lookup"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          close();
        }
      }}
    >
      <div className="w-full max-w-2xl rounded-3xl bg-background border border-border shadow-floating overflow-hidden animate-in slide-in-from-top-3 duration-150">
        {/* Compact Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-border bg-card flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <Tag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground leading-tight">
                Quick Price Lookup
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                Instant perfume selling prices • Read-only
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/quick-price"
              onClick={close}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-secondary border border-border text-xs font-medium text-foreground hover:bg-accent transition-colors"
            >
              <span>Full View</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={close}
              aria-label="Close Quick Price"
              className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Results */}
        <div className="p-4 sm:p-5">
          <QuickPriceView mode="overlay" onClose={close} />
        </div>
      </div>
    </div>
  );
}
