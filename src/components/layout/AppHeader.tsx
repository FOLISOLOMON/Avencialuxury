"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Search, Tag } from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { ProfileDropdown } from "./ProfileDropdown";
import { useOptionalSettings } from "@/components/settings/SettingsContext";
import { useQuickPrice } from "@/components/quick-price/QuickPriceProvider";

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Dashboard", subtitle: "Operations & financial summary" },
  "/sales": { title: "Sales & POS", subtitle: "Transactions, point of sale & receipts" },
  "/online-orders": { title: "Online Orders", subtitle: "Storefront requests & sale conversion" },
  "/marketing": { title: "Avencia Marketing Studio", subtitle: "Storefront promotions, announcements & priority control" },
  "/products": { title: "Products", subtitle: "Fragrance catalog, inventory & pricing" },
  "/customers": { title: "Customers & Debt", subtitle: "Client ledgers, receivables & history" },
  "/batches": { title: "Batches & Supply", subtitle: "Inventory shipments & cost allocations" },
  "/shipments": { title: "Inbound Shipments", subtitle: "Receiving, customs & PO approvals" },
  "/supplier-invoices": { title: "Supplier Invoices & AP", subtitle: "Vendor bills, payments & credits" },
  "/landed-cost": { title: "Landed Cost Clearing", subtitle: "GL 1390 clearing & capitalization" },
  "/accounting": { title: "Accounting & GL", subtitle: "Chart of accounts, statements & journals" },
  "/inventory": { title: "Inventory Ledger", subtitle: "Stock balance adjustments & audit logs" },
  "/expenses": { title: "Expenses", subtitle: "Operating outflows & expenditure tracking" },
  "/profit": { title: "Profit Allocation", subtitle: "Capital reserve, operating needs & distributions" },
  "/suppliers": { title: "Suppliers", subtitle: "Vendor directory & purchase records" },
  "/feedback": { title: "Customer Feedback", subtitle: "Ratings, product insights & follow-ups" },
  "/reports": { title: "Reports & Analytics", subtitle: "Business performance & exports" },
  "/settings": { title: "Settings", subtitle: "Preferences & configuration" },
  "/profile": { title: "Business Profile", subtitle: "Company credentials & entity details" },
  "/ai": { title: "Avencia AI Assistant", subtitle: "Ledger-grounded query assistant" },
};

const QUICK_ROUTES = [
  { label: "Quick Price", href: "/quick-price" },
  { label: "Dashboard", href: "/" },
  { label: "Sales & POS", href: "/sales" },
  { label: "Online Orders", href: "/online-orders" },
  { label: "Marketing Studio", href: "/marketing" },
  { label: "Products", href: "/products" },
  { label: "Customers", href: "/customers" },
  { label: "Batches", href: "/batches" },
  { label: "Inbound Shipments", href: "/shipments" },
  { label: "Inventory", href: "/inventory" },
  { label: "Expenses", href: "/expenses" },
  { label: "Supplier Invoices", href: "/supplier-invoices" },
  { label: "Landed Cost", href: "/landed-cost" },
  { label: "Accounting & GL", href: "/accounting" },
  { label: "Profit Allocation", href: "/profit" },
  { label: "Reports", href: "/reports" },
  { label: "Avencia AI", href: "/ai" },
  { label: "Settings", href: "/settings" },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const settings = useOptionalSettings();
  const { open: openQuickPrice } = useQuickPrice();
  const isSettingsMode = pathname === "/settings" || pathname.startsWith("/settings/");
  const [pendingCancellations, setPendingCancellations] = React.useState(0);
  const [quickQuery, setQuickQuery] = React.useState("");
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [highlightedIndex, setHighlightedIndex] = React.useState(0);

  const matchingRoutes = React.useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return QUICK_ROUTES.filter((r) => r.label.toLowerCase().includes(q)).slice(0, 6);
  }, [quickQuery]);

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

  return (
    <header className="flex-shrink-0 z-20 h-16 bg-card border-b border-border px-4 sm:px-6 flex items-center justify-between select-none w-full">
      <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-3">
        {/* Left Side: Mobile Logo / Back control + Title / Subtitle */}
        <div className="flex items-center gap-3 min-w-0">
          {/* In settings mode on mobile with category open, show Back to Categories button */}
          {isSettingsMode && settings && settings.mobileView === "content" ? (
            <button
              type="button"
              onClick={() => settings.setMobileView("list")}
              className="md:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-secondary/80 border border-border text-foreground hover:bg-secondary text-xs font-semibold shrink-0 cursor-pointer"
              aria-label="Back to categories"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-primary" />
              <span>Categories</span>
            </button>
          ) : (
            /* Standard Mobile Logo Mark */
            <Link href="/" className="md:hidden flex items-center gap-2 flex-shrink-0">
              <Image
                src="/logo/avencia-mark-dark.png"
                alt="Avencia"
                width={28}
                height={28}
                className="h-7 w-auto object-contain block dark:hidden"
                priority
              />
              <Image
                src="/logo/avencia-mark-light.png"
                alt="Avencia"
                width={28}
                height={28}
                className="h-7 w-auto object-contain hidden dark:block"
                priority
              />
            </Link>
          )}

          {/* Title & Subtitle */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-sm sm:text-base text-foreground tracking-tight leading-tight truncate">
                {current.title}
              </h1>
              {isSettingsMode && settings && settings.activeCategoryMeta.ownerOnly && (
                <span className="hidden sm:inline-block text-[9px] uppercase tracking-wide font-bold px-2 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30">
                  Owner Protected
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground hidden sm:block truncate leading-tight mt-0.5">
              {current.subtitle}
            </p>
          </div>
        </div>

        {/* Center/Right: Pill Quick Search + Quick Price + Actions */}
        <div className="flex items-center gap-2.5 flex-shrink-0">
          <button
            type="button"
            onClick={openQuickPrice}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-full bg-secondary/90 hover:bg-secondary border border-border text-xs font-semibold text-foreground transition-colors active:scale-95 cursor-pointer"
            title="Quick Price Lookup (Ctrl + K)"
            aria-label="Open Quick Price Lookup"
          >
            <Tag className="w-3.5 h-3.5 text-foreground" />
            <span className="hidden sm:inline">Quick Price</span>
            <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-card border border-border text-[10px] font-mono text-muted-foreground leading-none">
              Ctrl+K
            </kbd>
          </button>

          <div className="relative hidden lg:block w-56">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              role="combobox"
              aria-label="Jump to page"
              aria-expanded={searchOpen && matchingRoutes.length > 0}
              aria-controls="header-quick-jump-list"
              aria-activedescendant={
                searchOpen && matchingRoutes[highlightedIndex]
                  ? `quick-jump-opt-${highlightedIndex}`
                  : undefined
              }
              value={quickQuery}
              onFocus={() => {
                setSearchOpen(true);
                setHighlightedIndex(0);
              }}
              onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              onChange={(e) => {
                setQuickQuery(e.target.value);
                setSearchOpen(true);
                setHighlightedIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && matchingRoutes.length > 0) {
                  e.preventDefault();
                  setSearchOpen(true);
                  setHighlightedIndex((prev) => (prev + 1) % matchingRoutes.length);
                } else if (e.key === "ArrowUp" && matchingRoutes.length > 0) {
                  e.preventDefault();
                  setSearchOpen(true);
                  setHighlightedIndex(
                    (prev) => (prev - 1 + matchingRoutes.length) % matchingRoutes.length
                  );
                } else if (e.key === "Escape") {
                  setSearchOpen(false);
                } else if (e.key === "Enter" && matchingRoutes.length > 0) {
                  const chosen = matchingRoutes[highlightedIndex] || matchingRoutes[0];
                  router.push(chosen.href);
                  setQuickQuery("");
                  setSearchOpen(false);
                }
              }}
              placeholder="Jump to page..."
              className="w-full h-9 pl-8 pr-3 rounded-full bg-muted/70 border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/25"
            />
            {searchOpen && matchingRoutes.length > 0 && (
              <div
                id="header-quick-jump-list"
                role="listbox"
                className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-popover border border-border shadow-floating py-1.5 z-50"
              >
                {matchingRoutes.map((r, idx) => (
                  <button
                    key={r.href}
                    id={`quick-jump-opt-${idx}`}
                    role="option"
                    aria-selected={idx === highlightedIndex}
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={() => {
                      router.push(r.href);
                      setQuickQuery("");
                      setSearchOpen(false);
                    }}
                    className={`w-full px-3.5 py-2 text-left text-xs font-medium text-foreground transition-colors ${
                      idx === highlightedIndex ? "bg-secondary" : "hover:bg-secondary"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {pendingCancellations > 0 && (
            <Link
              href="/sales?tab=cancellations"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning/15 border border-warning/35 text-warning hover:bg-warning/25 transition-colors text-xs font-medium cursor-pointer"
              title={`${pendingCancellations} pending worker cancellation request${pendingCancellations > 1 ? "s" : ""} awaiting review`}
            >
              <span className="w-2 h-2 rounded-full bg-warning animate-ping inline-block" />
              <span className="font-semibold hidden sm:inline">Cancellations</span>
              <span className="bg-warning text-warning-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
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
