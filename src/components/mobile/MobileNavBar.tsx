"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Receipt, Plus, Package, Users } from "lucide-react";
import { cn } from "@/lib/utils";

function MobileNavBarContent() {
  const pathname = usePathname();

  // Keep /mobile/sell checkout bar completely unobstructed
  if (pathname === "/mobile/sell") {
    return null;
  }

  const navItems = [
    {
      href: "/mobile",
      label: "Home",
      icon: Home,
      active:
        pathname === "/mobile" &&
        !pathname.startsWith("/mobile/sales") &&
        !pathname.startsWith("/mobile/products") &&
        !pathname.startsWith("/mobile/customers"),
    },
    {
      href: "/mobile/sales",
      label: "Sales",
      icon: Receipt,
      active: pathname.startsWith("/mobile/sales"),
    },
    {
      href: "/mobile/sell",
      label: "New Sale",
      icon: Plus,
      active: pathname === "/mobile/sell",
      isAction: true,
    },
    {
      href: "/mobile/products",
      label: "Products",
      icon: Package,
      active: pathname.startsWith("/mobile/products"),
    },
    {
      href: "/mobile/customers",
      label: "Customers",
      icon: Users,
      active: pathname.startsWith("/mobile/customers"),
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none pb-[max(0.85rem,env(safe-area-inset-bottom))] px-4 flex justify-center"
    >
      {/* Floating Capsule Dock */}
      <div className="pointer-events-auto rounded-2xl bg-card/95 backdrop-blur-xl border border-border shadow-floating p-1.5 flex items-center gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "min-w-[56px] min-h-[46px] px-2 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95",
                item.active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : item.isAction
                  ? "bg-secondary text-foreground hover:bg-primary hover:text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/70"
              )}
            >
              <Icon className={cn("w-4 h-4", item.active && "stroke-[2.25]")} />
              <span className="text-[10px] font-medium leading-none tracking-tight">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function MobileNavBar() {
  return (
    <React.Suspense fallback={null}>
      <MobileNavBarContent />
    </React.Suspense>
  );
}
