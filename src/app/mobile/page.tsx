"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Plus,
  ShoppingBag,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Receipt,
  Users,
  Package,
  Clock,
  Wallet,
  Tag,
} from "lucide-react";
import { useMobileProducts, useSyncStatus } from "@/lib/mobile/hooks";
import { MobileSaleSummary } from "@/lib/mobile/types";
import { getPendingSales } from "@/lib/mobile/db";
import { PwaInstallBanner } from "@/components/mobile/PwaInstallBanner";

export default function MobileHomePage() {
  const { products, loading: productsLoading } = useMobileProducts();
  const { state: syncState, lastSyncedAt } = useSyncStatus();

  const [todayRevenue, setTodayRevenue] = useState(0);
  const [todayCollected, setTodayCollected] = useState(0);
  const [todaySalesCount, setTodaySalesCount] = useState(0);
  const [recentSales, setRecentSales] = useState<MobileSaleSummary[]>([]);
  const [loadingSales, setLoadingSales] = useState(true);
  const [debtSummary, setDebtSummary] = useState<{
    totalOutstandingDebt: number;
    totalDebtorsCount: number;
    dueToday: { amount: number; count: number };
    upcoming: { amount: number; count: number };
    overdue: { amount: number; count: number };
  } | null>(null);

  // Fetch today's sales summary from shared backend API & local pending queue
  useEffect(() => {
    let isMounted = true;

    async function loadSalesSummary() {
      try {
        let pendingToday: MobileSaleSummary[] = [];
        let pendingRev = 0;
        let pendingPaid = 0;

        try {
          const pending = await getPendingSales();
          const startOfToday = new Date();
          startOfToday.setHours(0, 0, 0, 0);

          const filteredPending = pending.filter((p) => {
            const d = new Date(p.saleDate);
            return !isNaN(d.getTime()) && d >= startOfToday;
          });

          pendingRev = filteredPending.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
          pendingPaid = filteredPending.reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0);

          pendingToday = filteredPending.map((p) => ({
            id: p.offlineId,
            receiptNumber: "PENDING",
            saleDate: p.saleDate,
            totalAmount: p.totalAmount,
            amountPaid: p.amountPaid,
            paymentStatus: p.paymentStatus,
            paymentMethod: p.paymentMethod,
            customer: p.customerId ? { id: p.customerId, name: p.customerName || "Customer" } : null,
            items: p.items.map((it) => ({
              id: it.productId,
              product: { name: it.productName },
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              subtotal: it.quantity * it.unitPrice,
            })),
          }));
        } catch (dbErr) {
          console.warn("Could not inspect local pending sales:", dbErr);
        }

        // Fetch sales and debt summary in parallel
        const [salesRes, debtRes] = await Promise.all([
          fetch("/api/sales?quickRange=today"),
          fetch("/api/debt?view=summary"),
        ]);

        if (debtRes.ok) {
          const debtJson = await debtRes.json();
          if (debtJson.success && isMounted) {
            setDebtSummary(debtJson.data);
          }
        }

        if (salesRes.ok) {
          const json = await salesRes.json();
          if (json.success && isMounted) {
            const serverRevenue = Number(json.summary?.totalSalesRevenue ?? json.summary?.totalRevenue ?? 0);
            const serverCollected = Number(json.summary?.totalAmountCollected ?? serverRevenue);
            const serverCount = Number(json.summary?.totalTransactions ?? json.summary?.totalSalesCount ?? 0);

            setTodayRevenue(serverRevenue + pendingRev);
            setTodayCollected(serverCollected + pendingPaid);
            setTodaySalesCount(serverCount + pendingToday.length);

            const serverSales: MobileSaleSummary[] = Array.isArray(json.data) ? json.data : [];
            const combinedSales = [...pendingToday, ...serverSales];
            setRecentSales(combinedSales.slice(0, 3));
            return;
          }
        }

        // Fallback to local pending if offline
        if (isMounted && pendingToday.length > 0) {
          setTodayRevenue(pendingRev);
          setTodayCollected(pendingPaid);
          setTodaySalesCount(pendingToday.length);
          setRecentSales(pendingToday.slice(0, 3));
        }
      } catch (err) {
        console.warn("Could not fetch today sales summary:", err);
      } finally {
        if (isMounted) setLoadingSales(false);
      }
    }

    loadSalesSummary();

    const handleFocus = () => loadSalesSummary();
    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleFocus);

    return () => {
      isMounted = false;
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleFocus);
    };
  }, [lastSyncedAt, syncState]);

  // Calculate low stock items count from cached products
  const lowStockCount = products.filter(
    (p) => p.stockLevel <= (p.lowStockAlert || 5) && p.stockLevel > 0
  ).length;

  const outOfStockCount = products.filter((p) => p.stockLevel <= 0).length;

  const currentDateFormatted = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });

  const collectionRate =
    todayRevenue > 0 ? Math.min(100, Math.round((todayCollected / todayRevenue) * 100)) : 100;

  return (
    <div className="space-y-4">
      {/* 1. Reference Image 1 Header */}
      <div className="flex items-end justify-between pt-1">
        <div>
          <h1 className="text-2xl font-semibold text-foreground tracking-[-0.025em]">
            Sales Insights
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {currentDateFormatted}
          </p>
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-secondary text-muted-foreground border border-border/70">
          {todaySalesCount} {todaySalesCount === 1 ? "Sale" : "Sales"} Today
        </span>
      </div>

      {/* 2. Quick-Action Pill Row */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <Link
          href="/mobile/sell"
          className="h-9 px-4 rounded-full bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-subtle active:scale-95 transition-transform"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>New Sale</span>
        </Link>
        <Link
          href="/quick-price"
          className="h-9 px-3.5 rounded-full bg-card border border-border text-foreground hover:bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all"
        >
          <Tag className="w-3.5 h-3.5 text-foreground" />
          <span>Quick Price</span>
        </Link>
        <Link
          href="/mobile/sales"
          className="h-9 px-3.5 rounded-full bg-card border border-border text-foreground hover:bg-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all"
        >
          <Receipt className="w-3.5 h-3.5 text-muted-foreground" />
          <span>Sales</span>
        </Link>
        <Link
          href="/mobile/products"
          className="h-9 px-3.5 rounded-full bg-card border border-border text-foreground hover:bg-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all"
        >
          <Package className="w-3.5 h-3.5 text-muted-foreground" />
          <span>Products</span>
        </Link>
        <Link
          href="/mobile/customers"
          className="h-9 px-3.5 rounded-full bg-card border border-border text-foreground hover:bg-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all"
        >
          <Users className="w-3.5 h-3.5 text-muted-foreground" />
          <span>Customers</span>
        </Link>
      </div>

      {/* 3. Your Analytics Bento Container (Reference Image 1 Screen 1) */}
      <div className="rounded-[28px] bg-card border border-border p-4 shadow-card space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">
              Live Summary
            </p>
            <h2 className="text-base font-semibold text-foreground tracking-[-0.02em]">
              Your Analytics
            </h2>
          </div>
          <Link
            href="/mobile/sales"
            aria-label="Open sales analytics"
            className="w-8 h-8 rounded-full bg-secondary border border-border/80 flex items-center justify-center text-foreground hover:bg-primary hover:text-primary-foreground transition-colors shrink-0"
          >
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>

        {/* 2x2 KPI Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {/* KPI 1: Obsidian Hero — Today's Sales */}
          <Link
            href="/mobile/sales"
            className="rounded-2xl p-3.5 hero-obsidian border shadow-subtle flex flex-col justify-between min-h-[112px] active:scale-[0.99] transition-transform"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-300 truncate">
                Today&apos;s Sales
              </span>
              <div className="w-6 h-6 rounded-full bg-white/10 text-white flex items-center justify-center shrink-0">
                <ShoppingBag className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-lg font-semibold tracking-[-0.025em] text-white tabular-nums truncate">
                GH₵{todayRevenue.toLocaleString("en-GH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                {todaySalesCount} {todaySalesCount === 1 ? "order" : "orders"} today
              </p>
            </div>
          </Link>

          {/* KPI 2: Collected */}
          <Link
            href="/mobile/sales"
            className="rounded-2xl p-3.5 bg-secondary/60 border border-border/70 flex flex-col justify-between min-h-[112px] hover:border-foreground/25 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground truncate">
                Collected
              </span>
              <div className="w-6 h-6 rounded-full bg-card border border-border text-foreground flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-lg font-semibold tracking-[-0.025em] text-foreground tabular-nums truncate">
                GH₵{todayCollected.toLocaleString("en-GH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                {collectionRate}% collection rate
              </p>
            </div>
          </Link>

          {/* KPI 3: Credit / Debt */}
          <Link
            href="/mobile/customers?filter=debt"
            className="rounded-2xl p-3.5 bg-secondary/60 border border-border/70 flex flex-col justify-between min-h-[112px] hover:border-foreground/25 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground truncate">
                Credit / Debt
              </span>
              <div className="w-6 h-6 rounded-full bg-card border border-border text-foreground flex items-center justify-center shrink-0">
                <Users className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-lg font-semibold tracking-[-0.025em] text-foreground tabular-nums truncate">
                GH₵{(debtSummary?.totalOutstandingDebt ?? 0).toLocaleString("en-GH", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                {debtSummary?.totalDebtorsCount ?? 0} open accounts
              </p>
            </div>
          </Link>

          {/* KPI 4: Stock Health */}
          <Link
            href="/mobile/products"
            className="rounded-2xl p-3.5 bg-secondary/60 border border-border/70 flex flex-col justify-between min-h-[112px] hover:border-foreground/25 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground truncate">
                Stock Health
              </span>
              <div className="w-6 h-6 rounded-full bg-card border border-border text-foreground flex items-center justify-center shrink-0">
                <Package className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-lg font-semibold tracking-[-0.025em] text-foreground tabular-nums truncate">
                {productsLoading ? "—" : products.length}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                {lowStockCount + outOfStockCount > 0
                  ? `${lowStockCount + outOfStockCount} need restock`
                  : "All stocked"}
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* PWA Mobile Installation Banner */}
      <PwaInstallBanner />

      {/* Due Date & Debt Reminder Banner */}
      {debtSummary && (debtSummary.overdue.count > 0 || debtSummary.dueToday.count > 0 || debtSummary.totalOutstandingDebt > 0) && (
        <Link
          href="/mobile/customers?filter=debt"
          className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
            debtSummary.overdue.count > 0
              ? "bg-destructive/10 border-destructive/25 text-destructive"
              : "bg-warning/10 border-warning/25 text-warning"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Clock className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {debtSummary.overdue.count > 0
                  ? `${debtSummary.overdue.count} overdue payment${debtSummary.overdue.count === 1 ? "" : "s"} (GH₵${debtSummary.overdue.amount.toFixed(2)})`
                  : debtSummary.dueToday.count > 0
                  ? `${debtSummary.dueToday.count} payment${debtSummary.dueToday.count === 1 ? "" : "s"} due today (GH₵${debtSummary.dueToday.amount.toFixed(2)})`
                  : `GH₵${debtSummary.totalOutstandingDebt.toFixed(2)} outstanding customer credit`}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {debtSummary.upcoming.count > 0
                  ? `${debtSummary.upcoming.count} upcoming in 7d • Tap to view debtors`
                  : "Tap to inspect accounts & send reminders"}
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>
      )}

      {/* Low Stock Warning Banner */}
      {(lowStockCount > 0 || outOfStockCount > 0) && (
        <Link
          href="/mobile/products?filter=low"
          className="flex items-center justify-between p-3.5 rounded-2xl bg-warning/10 border border-warning/25 text-warning transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {outOfStockCount > 0
                  ? `${outOfStockCount} out of stock, ${lowStockCount} low`
                  : `${lowStockCount} perfumes running low on stock`}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">Tap to inspect inventory</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </Link>
      )}

      {/* 4. Recent Sales Bento Card (Reference Image 1 Ranked List) */}
      <div className="rounded-[28px] bg-card border border-border p-4 shadow-card space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">
              Latest Checkout Activity
            </p>
            <h3 className="text-base font-semibold text-foreground tracking-[-0.02em]">
              Recent Sales
            </h3>
          </div>
          <Link
            href="/mobile/sales"
            aria-label="View all sales"
            className="w-8 h-8 rounded-full bg-secondary border border-border/80 flex items-center justify-center text-foreground hover:bg-primary hover:text-primary-foreground transition-colors shrink-0"
          >
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>

        {loadingSales ? (
          <div className="p-4 rounded-2xl bg-secondary/40 text-center text-xs text-muted-foreground">
            Loading recent sales...
          </div>
        ) : recentSales.length === 0 ? (
          <div className="p-5 rounded-2xl border border-dashed border-border text-center space-y-1.5">
            <p className="text-xs font-semibold text-foreground">No sales recorded yet today</p>
            <p className="text-[11px] text-muted-foreground">
              Tap &apos;+ New Sale&apos; to record your first perfume sale.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {recentSales.map((sale, idx) => {
              const name = sale.customer?.name || "Walk-in Customer";
              const initials = name
                .split(" ")
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || "")
                .join("") || "WC";

              return (
                <Link
                  key={sale.id}
                  href="/mobile/sales"
                  className="p-3 rounded-2xl bg-secondary/45 border border-border/60 flex items-center justify-between gap-3 hover:border-foreground/20 active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[11px] font-mono text-muted-foreground w-4 shrink-0 tabular-nums">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="w-9 h-9 rounded-full bg-card border border-border flex items-center justify-center text-[11px] font-semibold text-foreground shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {sale.items?.length || 1} item(s) •{" "}
                        {new Date(sale.saleDate).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-semibold text-foreground tabular-nums">
                      GH₵{sale.totalAmount.toFixed(2)}
                    </p>
                    <div className="flex items-center gap-1 justify-end mt-0.5">
                      {(sale as any).cancellationRequest?.status === "PENDING" && (
                        <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30">
                          Cancel Pending
                        </span>
                      )}
                      <span
                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          sale.paymentStatus === "PAID"
                            ? "bg-success/10 text-success"
                            : sale.paymentStatus === "PARTIAL"
                            ? "bg-warning/10 text-warning"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        {sale.paymentStatus}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
