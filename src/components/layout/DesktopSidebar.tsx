"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Layers,
  Receipt,
  Users,
  Truck,
  MessageSquare,
  BarChart3,
  Settings,
  Tag,
  Globe,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Sun, Moon } from "lucide-react";

interface SidebarGroup {
  label: string;
  items: Array<{
    name: string;
    href: string;
    icon: LucideIcon;
    badge?: string;
  }>;
}

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    label: "Overview",
    items: [
      { name: "Dashboard", href: "/", icon: LayoutDashboard },
    ],
  },
  {
    label: "Operations",
    items: [
      { name: "Sales & POS", href: "/sales", icon: ShoppingBag },
      { name: "Online Orders", href: "/online-orders", icon: Globe },
      { name: "Products", href: "/products", icon: Package },
      { name: "Quick Price", href: "/quick-price", icon: Tag, badge: "Ctrl+K" },
      { name: "Batches", href: "/batches", icon: Layers },
    ],
  },
  {
    label: "Growth & Clients",
    items: [
      { name: "Customers", href: "/customers", icon: Users },
      { name: "Marketing", href: "/marketing", icon: Megaphone },
      { name: "Verified Reviews", href: "/feedback", icon: MessageSquare },
    ],
  },
  {
    label: "Finance & System",
    items: [
      { name: "Expenses", href: "/expenses", icon: Receipt },
      { name: "Suppliers", href: "/suppliers", icon: Truck },
      { name: "Reports & Analytics", href: "/reports", icon: BarChart3 },
      { name: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [pendingCancellations, setPendingCancellations] = React.useState(0);
  const [pendingOnlineOrders, setPendingOnlineOrders] = React.useState(0);

  React.useEffect(() => {
    const fetchPending = async () => {
      try {
        const res = await fetch("/api/sales/cancellations?status=PENDING");
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setPendingCancellations(json.data.length);
        }
      } catch (e) {
        // ignore
      }
    };
    const fetchPendingOnlineOrders = async () => {
      try {
        const res = await fetch("/api/online-orders?status=AWAITING_REVIEW");
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setPendingOnlineOrders(json.data.length);
        }
      } catch (e) {
        // ignore
      }
    };
    fetchPending();
    fetchPendingOnlineOrders();

    const handleSync = () => fetchPending();
    const handleOnlineOrderSync = () => fetchPendingOnlineOrders();
    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    window.addEventListener("avencia:sync:online-orders", handleOnlineOrderSync);
    return () => {
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
      window.removeEventListener("avencia:sync:online-orders", handleOnlineOrderSync);
    };
  }, []);

  return (
    <aside
      aria-label="Sidebar navigation"
      className="hidden md:flex flex-col w-60 bg-card border-r border-border h-full z-30 select-none flex-shrink-0"
    >
      {/* Brand Header */}
      <div className="h-16 px-4 border-b border-border flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group min-w-0">
          <div className="min-w-0">
            <Image
              src="/logo/avencia-lockup-dark.png"
              alt="Avencia"
              width={116}
              height={32}
              className="h-7 w-auto object-contain block dark:hidden"
              priority
            />
            <Image
              src="/logo/avencia-lockup-light.png"
              alt="Avencia"
              width={116}
              height={32}
              className="h-7 w-auto object-contain hidden dark:block"
              priority
            />
            <span className="text-[10px] text-muted-foreground block leading-tight mt-0.5">
              Fragrance Retail OS
            </span>
          </div>
        </Link>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto custom-scrollbar">
        {SIDEBAR_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = pathname === item.href;
                const Icon = item.icon;
                const isSales = item.href === "/sales";
                const isOnlineOrders = item.href === "/online-orders";

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all",
                      isActive
                        ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary/70 font-medium"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          "w-4 h-4 flex-shrink-0",
                          isActive ? "text-primary-foreground" : "text-muted-foreground"
                        )}
                      />
                      <span className="truncate">{item.name}</span>
                    </div>

                    {isSales && pendingCancellations > 0 ? (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-warning text-warning-foreground animate-pulse">
                        {pendingCancellations}
                      </span>
                    ) : isOnlineOrders && pendingOnlineOrders > 0 ? (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500 text-white">
                        {pendingOnlineOrders}
                      </span>
                    ) : item.badge ? (
                      <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-full bg-secondary text-muted-foreground border border-border">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Light/Dark Pill Toggle & Profile */}
      <div className="p-3 border-t border-border space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/profile"
            className={cn(
              "flex items-center gap-2 p-1.5 rounded-xl transition-colors flex-1 min-w-0",
              pathname === "/profile"
                ? "bg-secondary text-foreground font-semibold"
                : "hover:bg-secondary/70 text-muted-foreground hover:text-foreground"
            )}
          >
            <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center flex-shrink-0 text-xs font-bold">
              A
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-foreground truncate leading-tight">
                Avencia
              </div>
              <div className="text-[10px] text-muted-foreground truncate leading-tight">
                Profile
              </div>
            </div>
          </Link>

          <div
            className="inline-flex items-center p-0.5 rounded-full bg-secondary border border-border shrink-0"
            role="group"
            aria-label="Color theme"
          >
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center transition-colors",
                resolvedTheme === "light"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
              aria-label="Light mode"
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center transition-colors",
                resolvedTheme === "dark"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
              aria-label="Dark mode"
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
