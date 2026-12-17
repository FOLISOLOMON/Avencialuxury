"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Sparkles,
  ShoppingBag,
  Package,
  Layers,
  Boxes,
  Receipt,
  PiggyBank,
  Users,
  Truck,
  MessageSquare,
  BarChart3,
  Settings,
  Ship,
  FileText,
  Scale,
  BookOpen,
  HeartHandshake,
  Tag,
  Globe,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Sun, Moon, ArrowUpRight } from "lucide-react";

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
      { name: "Ask Avencia AI", href: "/ai", icon: Sparkles },
    ],
  },
  {
    label: "Operations",
    items: [
      { name: "Sales & POS", href: "/sales", icon: ShoppingBag },
      { name: "Online Orders", href: "/online-orders", icon: Globe },
      { name: "Marketing", href: "/marketing", icon: Megaphone },
      { name: "Products", href: "/products", icon: Package },
      { name: "Quick Price", href: "/quick-price", icon: Tag, badge: "Ctrl+K" },
      { name: "Batches", href: "/batches", icon: Layers },
      { name: "Inbound Shipments", href: "/shipments", icon: Ship },
      { name: "Inventory Ledger", href: "/inventory", icon: Boxes },
    ],
  },
  {
    label: "Finance",
    items: [
      { name: "Expenses", href: "/expenses", icon: Receipt },
      { name: "Supplier Invoices", href: "/supplier-invoices", icon: FileText },
      { name: "Landed Cost", href: "/landed-cost", icon: Scale },
      { name: "Accounting & GL", href: "/accounting", icon: BookOpen },
      { name: "Profit Allocation", href: "/profit", icon: PiggyBank },
    ],
  },
  {
    label: "Relationships",
    items: [
      { name: "Customers", href: "/customers", icon: Users },
      { name: "Customer Intelligence", href: "/customer-intelligence", icon: HeartHandshake },
      { name: "Customer Feedback", href: "/feedback", icon: MessageSquare },
      { name: "Suppliers", href: "/suppliers", icon: Truck },
    ],
  },
  {
    label: "System",
    items: [
      { name: "Reports & Analytics", href: "/reports", icon: BarChart3 },
      { name: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [pendingCancellations, setPendingCancellations] = React.useState(0);
  const [pendingStockMatches, setPendingStockMatches] = React.useState(0);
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
    const fetchPendingMatches = async () => {
      try {
        const res = await fetch("/api/customer-intelligence/overview");
        const json = await res.json();
        if (json.success && json.data?.kpis) {
          setPendingStockMatches(Number(json.data.kpis.pendingMatchesCount || 0));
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
    fetchPendingMatches();
    fetchPendingOnlineOrders();

    const handleSync = () => fetchPending();
    const handleCiSync = () => fetchPendingMatches();
    const handleOnlineOrderSync = () => fetchPendingOnlineOrders();
    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    window.addEventListener("avencia:sync:customer-intelligence", handleCiSync);
    window.addEventListener("avencia:sync:online-orders", handleOnlineOrderSync);
    return () => {
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
      window.removeEventListener("avencia:sync:customer-intelligence", handleCiSync);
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
                const isCustomerIntel = item.href === "/customer-intelligence";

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
                    ) : isCustomerIntel && pendingStockMatches > 0 ? (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-600 text-white">
                        {pendingStockMatches}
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

      {/* Bottom Obsidian AI Copilot Card (Image 3) + Light/Dark Pill Toggle (Image 4) + Profile */}
      <div className="p-3 border-t border-border space-y-2.5">
        <div className="hero-obsidian rounded-2xl border p-3.5 space-y-2.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Avencia AI Copilot</span>
            <Sparkles className="w-3.5 h-3.5 text-zinc-400" />
          </div>
          <p className="text-[11px] text-zinc-400 leading-snug">
            Instant stock alerts, profit analytics &amp; debtor queries.
          </p>
          <Link
            href="/ai"
            className="w-full h-8 px-3 rounded-full bg-white text-[#09090B] hover:bg-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
          >
            <span>Open Assistant</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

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
