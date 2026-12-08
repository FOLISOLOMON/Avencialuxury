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
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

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
      { name: "Products", href: "/products", icon: Package },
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
  const [pendingCancellations, setPendingCancellations] = React.useState(0);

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
    fetchPending();

    const handleSync = () => fetchPending();
    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    return () => {
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
    };
  }, []);

  return (
    <aside
      aria-label="Sidebar navigation"
      className="hidden md:flex flex-col w-64 bg-[#451E2D] text-[#F3EBDD] h-full z-30 select-none flex-shrink-0"
    >
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <Image
            src="/logo/avencia-lockup-ivory.png"
            alt="Avencia"
            width={132}
            height={40}
            className="h-9 w-auto object-contain"
            priority
          />
        </Link>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 px-3 py-3 space-y-5 overflow-y-auto custom-scrollbar">
        {SIDEBAR_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-[#F3EBDD]/45">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = pathname === item.href;
                const Icon = item.icon;
                const isSales = item.href === "/sales";

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all",
                      isActive
                        ? "bg-[#5A2A3D] text-[#F3EBDD] font-semibold shadow-sm"
                        : "text-[#F3EBDD]/70 hover:text-[#F3EBDD] hover:bg-[#5A2A3D]/50 font-medium"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          "w-4 h-4 flex-shrink-0",
                          isActive ? "text-[#B69A65]" : "text-[#F3EBDD]/65"
                        )}
                      />
                      <span className="truncate">{item.name}</span>
                    </div>

                    {isSales && pendingCancellations > 0 ? (
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-[#B69A65] text-[#2F131E] animate-pulse">
                        {pendingCancellations}
                      </span>
                    ) : item.badge ? (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#2F131E] text-[#F3EBDD]/80">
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

      {/* Bottom Featured Avencia AI Card (Reference Layout) */}
      <div className="p-3.5">
        <div className="rounded-2xl bg-[#2F131E] border border-[#F3EBDD]/10 p-3.5 space-y-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#B69A65]/15 flex items-center justify-center text-[#B69A65]">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-[#F3EBDD]">Avencia AI Copilot</div>
            <p className="text-[11px] text-[#F3EBDD]/65 leading-snug mt-0.5">
              Ask live questions on revenue, stock, and supplier balances.
            </p>
          </div>
          <Link
            href="/ai"
            className="block w-full text-center py-2 rounded-xl bg-[#B69A65] hover:bg-[#C3A876] text-[#2F131E] text-xs font-bold transition-colors"
          >
            Open Copilot →
          </Link>
        </div>
      </div>
    </aside>
  );
}
