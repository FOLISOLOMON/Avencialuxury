"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Moon, Sun, Tag } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useQuickPrice } from "@/components/quick-price/QuickPriceProvider";

export default function QuickPriceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const { userRole } = useQuickPrice();

  const backHref = userRole === "WORKER" ? "/mobile" : "/";
  const backLabel = userRole === "WORKER" ? "Mobile Home" : "Avencia";

  return (
    <div className="min-h-screen min-h-[100dvh] bg-background text-foreground antialiased flex flex-col">
      {/* Minimal Dedicated Top Bar (No dashboard widgets) */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-card/95 backdrop-blur-md border-b border-border px-3.5 sm:px-6 flex items-center">
        <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-secondary border border-border text-xs font-semibold text-foreground hover:bg-accent active:scale-95 transition-all shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </Link>

            <div className="hidden sm:flex items-center gap-2 pl-1">
              <Image
                src="/logo/avencia-mark-dark.png"
                alt="Avencia"
                width={22}
                height={22}
                className="h-5 w-auto object-contain block dark:hidden"
              />
              <Image
                src="/logo/avencia-mark-light.png"
                alt="Avencia"
                width={22}
                height={22}
                className="h-5 w-auto object-contain hidden dark:block"
              />
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              <Tag className="w-4 h-4 text-foreground shrink-0" />
              <h1 className="text-sm sm:text-base font-bold text-foreground tracking-tight truncate">
                Quick Price
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-secondary border border-border text-[11px] font-mono text-muted-foreground">
              Ctrl + K
            </span>
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label="Toggle color theme"
              className="w-9 h-9 rounded-full bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary active:scale-95 transition-all"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-safe">
        {children}
      </main>
    </div>
  );
}
