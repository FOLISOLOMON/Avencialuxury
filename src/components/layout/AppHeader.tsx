"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Search, Calendar } from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ProfileDropdown } from "./ProfileDropdown";
import { useOptionalSettings } from "@/components/settings/SettingsContext";

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Sales Dashboard", subtitle: "Operations & financial summary" },
  "/sales": { title: "Sales & POS", subtitle: "Transactions, point of sale & receipts" },
  "/products": { title: "Products", subtitle: "Fragrance catalog, inventory & pricing" },
  "/customers": { title: "Customers & Debt", subtitle: "Client ledgers, receivables & history" },
  "/batches": { title: "Batches & Supply", subtitle: "Inventory shipments & cost allocations" },
  "/shipments": { title: "Inbound Shipments", subtitle: "Physical receipts, PO prices & GRNI" },
  "/inventory": { title: "Inventory Ledger", subtitle: "Stock balance adjustments & audit logs" },
  "/expenses": { title: "Expenses", subtitle: "Operating outflows & expenditure tracking" },
  "/supplier-invoices": { title: "Supplier Invoices", subtitle: "Vendor bills, payments & credits" },
  "/landed-cost": { title: "Landed Cost", subtitle: "Account 1390 clearing & capitalization" },
  "/accounting": { title: "Accounting & GL", subtitle: "Trial balance, P&L, balance sheet & cutover" },
  "/profit": { title: "Profit Allocation", subtitle: "Capital reserve, operating needs & distributions" },
  "/suppliers": { title: "Suppliers", subtitle: "Vendor directory & purchase records" },
  "/feedback": { title: "Customer Feedback", subtitle: "Ratings, sentiment & service insights" },
  "/reports": { title: "Reports & Analytics", subtitle: "Business performance & exports" },
  "/settings": { title: "Settings", subtitle: "Preferences & configuration" },
  "/profile": { title: "Business Profile", subtitle: "Company credentials & entity details" },
  "/ai": { title: "Avencia AI Assistant", subtitle: "Ledger-grounded query assistant" },
};

const QUICK_ROUTES = [
  { label: "Dashboard", href: "/" },
  { label: "Sales & POS", href: "/sales" },
  { label: "Products", href: "/products" },
  { label: "Customers", href: "/customers" },
  { label: "Shipments", href: "/shipments" },
  { label: "Supplier Invoices", href: "/supplier-invoices" },
  { label: "Landed Cost", href: "/landed-cost" },
  { label: "Accounting & GL", href: "/accounting" },
  { label: "Reports", href: "/reports" },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const settings = useOptionalSettings();
  const isSettingsMode = pathname === "/settings" || pathname.startsWith("/settings/");
  const [pendingCancellations, setPendingCancellations] = React.useState(0);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;
    const fetchPending = async () => {
      try {
        const res = await fetch("/api/sales/cancellations?status=PENDING");
        if (res.ok) {
          const json = await res.json();
          if (mounted && json.success && Array.isArray(json.data)) {
            setPendingCancellations(json.data.length);
          }
        }
      } catch {
        // silent fail
      }
    };

    fetchPending();

    const handleSync = () => {
      fetchPending();
    };

    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:all", handleSync);

    return () => {
      mounted = false;
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:all", handleSync);
    };
  }, []);

  const current = isSettingsMode && settings
    ? {
        title: settings.activeCategoryMeta.name,
        subtitle: settings.activeCategoryMeta.shortDesc,
      }
    : PAGE_META[pathname] || {
        title: "Avencia",
        subtitle: "Fragrance Business Management",
      };

  const todayLabel = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const matchedRoutes = searchQuery.trim()
    ? QUICK_ROUTES.filter((r) =>
        r.label.toLowerCase().includes(searchQuery.trim().toLowerCase())
      )
    : [];

  return (
    <header className="flex-shrink-0 z-20 h-16 bg-[#451E2D] text-[#F3EBDD] px-4 sm:px-6 flex items-center justify-between select-none w-full">
      <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4">
        {/* Left Side: Mobile Logo / Back control OR Desktop Global Pill Search */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {isSettingsMode && settings && settings.mobileView === "content" ? (
            <button
              type="button"
              onClick={() => settings.setMobileView("list")}
              className="md:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#5A2A3D] text-[#F3EBDD] text-xs font-semibold shrink-0 cursor-pointer"
              aria-label="Back to categories"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#B69A65]" />
              <span>Categories</span>
            </button>
          ) : (
            <Link href="/" className="md:hidden flex items-center gap-2 flex-shrink-0">
              <div className="w-9 h-9 rounded-xl bg-[#2F131E] border border-[#F3EBDD]/15 p-1.5 flex items-center justify-center overflow-hidden">
                <Image
                  src="/logo/avencia-mark-ivory.png"
                  alt="Avencia"
                  width={24}
                  height={24}
                  className="w-full h-full object-contain"
                  priority
                />
              </div>
            </Link>
          )}

          {/* Mobile Page Title */}
          <div className="min-w-0 md:hidden">
            <h1 className="font-semibold text-sm text-[#F3EBDD] tracking-tight leading-tight truncate">
              {current.title}
            </h1>
          </div>

          {/* Desktop Global Search Pill (Reference Header Style) */}
          <div className="hidden md:block relative w-full max-w-md">
            <div className="flex items-center gap-2 h-10 px-3.5 rounded-full bg-[#2F131E] border border-[#F3EBDD]/10 focus-within:border-[#B69A65]/60 transition-colors">
              <Search className="w-4 h-4 text-[#F3EBDD]/50 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matchedRoutes[0]) {
                    router.push(matchedRoutes[0].href);
                    setSearchQuery("");
                  }
                }}
                placeholder="Jump to sales, products, customers, accounting..."
                className="w-full bg-transparent text-xs text-[#F3EBDD] placeholder:text-[#F3EBDD]/45 focus:outline-none"
              />
            </div>
            {searchFocused && matchedRoutes.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-card text-foreground border border-border shadow-floating py-1.5 z-50">
                {matchedRoutes.map((route) => (
                  <button
                    key={route.href}
                    type="button"
                    onMouseDown={() => {
                      router.push(route.href);
                      setSearchQuery("");
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs font-medium hover:bg-secondary flex items-center justify-between"
                  >
                    <span>{route.label}</span>
                    <span className="text-[10px] text-muted-foreground">{route.href}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Date Pill, Cancellations Alert, Bell & Profile */}
        <div className="flex items-center gap-2.5 flex-shrink-0">
          <div className="hidden lg:flex items-center gap-2 h-9 px-3.5 rounded-full bg-[#2F131E] border border-[#F3EBDD]/10 text-xs text-[#F3EBDD]/85">
            <Calendar className="w-3.5 h-3.5 text-[#B69A65]" />
            <span>{todayLabel}</span>
          </div>
          {pendingCancellations > 0 && (
            <Link
              href="/sales?tab=cancellations"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#B69A65] text-[#2F131E] hover:bg-[#C3A876] transition-colors text-xs font-bold cursor-pointer"
              title={`${pendingCancellations} pending worker cancellation request${pendingCancellations > 1 ? "s" : ""} awaiting review`}
            >
              <span className="font-semibold hidden sm:inline">Cancellations</span>
              <span className="bg-[#451E2D] text-[#F3EBDD] text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
                {pendingCancellations}
              </span>
            </Link>
          )}
          <NotificationBell />
          <ProfileDropdown />
        </div>
      </div>
    </header>
  );
}
