"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { Menu, Laptop, Search, Sun, Moon, Tag } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useQuickPrice } from "@/components/quick-price/QuickPriceProvider";

interface MobileHeaderProps {
  title?: string;
  subtitle?: string;
}

export function MobileHeader({ subtitle }: MobileHeaderProps) {
  const [isOwner, setIsOwner] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const { open: openQuickPrice } = useQuickPrice();

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const role = json?.user?.role || json?.data?.user?.role;
        if (role === "OWNER") {
          setIsOwner(true);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <header className="sticky top-0 z-30 w-full bg-background/95 backdrop-blur-md border-b border-border/70 px-4 py-3 transition-colors">
      <div className="flex items-center justify-between max-w-md mx-auto w-full gap-3">
        {/* Theme-aware Transparent Avencia Lockup */}
        <Link
          href="/mobile"
          className="flex items-center gap-2 min-w-0 active:opacity-80 transition-opacity"
        >
          <div className="min-w-0">
            <Image
              src="/logo/avencia-lockup-dark.png"
              alt="Avencia"
              width={108}
              height={30}
              className="h-7 w-auto object-contain block dark:hidden"
              priority
            />
            <Image
              src="/logo/avencia-lockup-light.png"
              alt="Avencia"
              width={108}
              height={30}
              className="h-7 w-auto object-contain hidden dark:block"
              priority
            />
            {subtitle && (
              <p className="text-[10px] text-muted-foreground leading-none mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </Link>

        {/* Reference Image 1 Clean Circular Icon Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={openQuickPrice}
            className="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center hover:opacity-90 active:scale-95 transition-all"
            aria-label="Quick Price Lookup"
            title="Quick Price Lookup"
          >
            <Tag className="w-4 h-4" />
          </button>

          <Link
            href="/mobile/products"
            className="w-11 h-11 rounded-full bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary active:scale-95 transition-all"
            aria-label="Search Products"
            title="Search Catalog"
          >
            <Search className="w-4 h-4" />
          </Link>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className="w-11 h-11 rounded-full bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary active:scale-95 transition-all"
            aria-label="Toggle color theme"
            title="Switch Theme"
          >
            {resolvedTheme === "dark" ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>

          {isOwner && (
            <Link
              href="/"
              className="w-11 h-11 rounded-full bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary active:scale-95 transition-all"
              title="Switch to Avencia OP Desktop Dashboard"
              aria-label="Desktop OP"
            >
              <Laptop className="w-4 h-4" />
            </Link>
          )}

          <Link
            href="/mobile/more"
            className="w-11 h-11 rounded-full bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary active:scale-95 transition-all"
            aria-label="More options"
            title="Menu & Settings"
          >
            <Menu className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}
