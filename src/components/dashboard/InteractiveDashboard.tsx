"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  Plus,
  ArrowRight,
  ArrowUpRight,
  Package,
  Users,
  Clock,
  Calendar,
  TrendingUp,
  DollarSign,
  Boxes,
  Wallet,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { computeFinancialSummary } from "@/lib/calculations/reporting-engine";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { MetricCard } from "@/components/ui/MetricCard";
import { Badge } from "@/components/ui/Badge";
import { Money } from "@/components/ui/Money";
import { MonochromeBarChart, MiniProgressRing } from "@/components/ui/SvgCharts";
import { Sheet } from "@/components/ui/Sheet";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { CancellationQueueCard } from "@/components/sales/CancellationQueueCard";

interface InteractiveDashboardProps {
  summary: any;
  activeBatches: any[];
  products: any[];
  sales?: any[];
  customers?: any[];
  settings?: any;
  cancellationRequests?: any[];
}

export function InteractiveDashboard({
  summary,
  activeBatches = [],
  products = [],
  sales = [],
  customers = [],
  settings,
  cancellationRequests = [],
}: InteractiveDashboardProps) {
  const router = useRouter();
  const toast = useToast();
  const currency = settings?.currency || "GHS";

  // Live cancellation requests tracking
  const [liveCancellationsCount, setLiveCancellationsCount] = useState<number>(
    cancellationRequests?.length || 0
  );

  const fetchLiveCancellations = useCallback(async () => {
    try {
      const res = await fetch("/api/sales/cancellations?status=PENDING");
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setLiveCancellationsCount(json.data.length);
        }
      }
    } catch (e) {
      // ignore
    }
  }, []);

  // Auto-refresh server props & live cancellations on real-time sync events
  useEffect(() => {
    fetchLiveCancellations();

    const handleSync = () => {
      fetchLiveCancellations();
      router.refresh();
    };
    window.addEventListener("avencia:sync", handleSync);
    window.addEventListener("avencia:sync:cancellations", handleSync);
    window.addEventListener("avencia:sync:sales", handleSync);
    return () => {
      window.removeEventListener("avencia:sync", handleSync);
      window.removeEventListener("avencia:sync:cancellations", handleSync);
      window.removeEventListener("avencia:sync:sales", handleSync);
    };
  }, [router, fetchLiveCancellations]);

  // Quick Action Modal states
  const [isQuickProductOpen, setIsQuickProductOpen] = useState(false);

  // Quick Product Form
  const [newProdName, setNewProdName] = useState("");
  const [newProdPrice, setNewProdPrice] = useState("");
  const [newProdCost, setNewProdCost] = useState("");
  const [isSavingProd, setIsSavingProd] = useState(false);

  // Timeframe pill state (Image 3 switcher)
  const [timeframe, setTimeframe] = useState<"day" | "week" | "month" | "year">("week");

  // 1. Calculate Period Stats
  const todayStats = useMemo(() => {
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const cutoff = new Date(now);
    if (timeframe === "day") cutoff.setDate(now.getDate() - 1);
    else if (timeframe === "week") cutoff.setDate(now.getDate() - 7);
    else if (timeframe === "month") cutoff.setDate(now.getDate() - 30);
    else cutoff.setFullYear(now.getFullYear() - 1);

    const validSales = sales.filter((s) => s.status !== "VOIDED");
    const periodSales = validSales.filter((s) => {
      if (!s.saleDate) return false;
      const d = new Date(s.saleDate);
      return timeframe === "day" ? d.toISOString().split("T")[0] === todayStr : d >= cutoff;
    });

    const todayOnly = validSales.filter((s) => (s.saleDate ? new Date(s.saleDate).toISOString().split("T")[0] === todayStr : false));
    const periodEngine = computeFinancialSummary({ sales: periodSales });
    const todayEngine = computeFinancialSummary({ sales: todayOnly });

    const revenue = periodEngine.netSales;
    const collected = periodEngine.cashCollected;
    const legacyUpfront = periodEngine.legacyUnrecordedUpfront;
    const totalEffectiveReceipts = collected + legacyUpfront;
    const profit = periodEngine.grossProfit;
    const count = periodSales.length;
    const collectionRate =
      revenue > 0 ? Math.min(100, Math.round((totalEffectiveReceipts / revenue) * 100)) : 100;

    return {
      revenue,
      collected,
      legacyUpfront,
      cashRefunded: periodEngine.cashRefunded,
      netCashFlow: periodEngine.netCashCollected,
      profit,
      count,
      collectionRate,
      todayCount: todayOnly.length,
      todayRevenue: todayEngine.netSales,
    };
  }, [sales, timeframe]);

  // 2. Critical Needs Attention Items (Low stock + Outstanding customer debt)
  const attentionItems = useMemo(() => {
    const lowStock = products.filter((p) => {
      const stock = p.remainingStock ?? 0;
      const threshold = p.lowStockThreshold ?? settings?.lowStockThreshold ?? 3;
      return stock <= threshold;
    });

    const debtors = customers.filter((c) => {
      const debt = Number(c.totalOutstandingDebt || 0);
      return debt > 0;
    });

    const totalDebt = debtors.reduce((sum, c) => sum + Number(c.totalOutstandingDebt || 0), 0);

    return {
      lowStock,
      debtors,
      totalDebt,
    };
  }, [products, customers, settings]);

  // Payment Deadlines & Debt Monitor Calculation
  const debtSummary = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let totalOutstanding = 0;
    let dueTodayAmount = 0;
    let dueTodayCount = 0;
    let overdueAmount = 0;
    let overdueCount = 0;
    const overdueCustomerIds = new Set<string>();
    let upcomingAmount = 0;
    let upcomingCount = 0;
    let noDueDateCount = 0;

    sales.forEach((s) => {
      if (s.status === "VOIDED" || s.status === "REFUNDED") return;
      const bal = Number(s.balanceDue || 0);
      if (bal <= 0) return;

      totalOutstanding += bal;

      if (!s.dueDate) {
        noDueDateCount++;
        return;
      }

      const due = new Date(s.dueDate);
      due.setHours(0, 0, 0, 0);
      const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

      if (diffDays < 0) {
        overdueAmount += bal;
        overdueCount++;
        if (s.customerId) overdueCustomerIds.add(s.customerId);
      } else if (diffDays === 0) {
        dueTodayAmount += bal;
        dueTodayCount++;
      } else if (diffDays <= 7) {
        upcomingAmount += bal;
        upcomingCount++;
      }
    });

    return {
      totalOutstanding,
      dueTodayAmount,
      dueTodayCount,
      overdueAmount,
      overdueCount,
      overdueDebtorsCount: overdueCustomerIds.size,
      upcomingAmount,
      upcomingCount,
      noDueDateCount,
    };
  }, [sales]);

  // 3. Trend Bar Chart Data (adapts cleanly to switcher)
  const trendData = useMemo(() => {
    const validSales = sales.filter((s) => s.status !== "VOIDED" && s.status !== "REFUNDED");
    if (timeframe === "year" || timeframe === "month") {
      const weeksCount = timeframe === "year" ? 6 : 6;
      const buckets: Array<{ label: string; value: number }> = [];
      const now = new Date();
      for (let i = weeksCount - 1; i >= 0; i--) {
        const d = new Date(now);
        if (timeframe === "year") {
          d.setMonth(now.getMonth() - i);
          const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          const val = validSales
            .filter((s) => s.saleDate && new Date(s.saleDate).toISOString().slice(0, 7) === mKey)
            .reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
          buckets.push({ label: d.toLocaleDateString("en-US", { month: "short" }), value: val });
        } else {
          const end = new Date(now);
          end.setDate(now.getDate() - i * 5);
          const start = new Date(end);
          start.setDate(end.getDate() - 5);
          const val = validSales
            .filter((s) => {
              if (!s.saleDate) return false;
              const sd = new Date(s.saleDate);
              return sd >= start && sd <= end;
            })
            .reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
          buckets.push({ label: end.toLocaleDateString("en-US", { month: "short", day: "numeric" }), value: val });
        }
      }
      return buckets;
    }

    const days: { [dateStr: string]: { label: string; value: number } } = {};
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split("T")[0];
      const label = d.toLocaleDateString("en-US", { weekday: "short" });
      days[key] = { label, value: 0 };
    }
    validSales.forEach((s) => {
      const key = s.saleDate ? new Date(s.saleDate).toISOString().split("T")[0] : "";
      if (days[key]) days[key].value += Number(s.totalAmount || 0);
    });
    return Object.values(days);
  }, [sales, timeframe]);

  // Week strip pills (Image 3 calendar strip)
  const weekStrip = useMemo(() => {
    const items: Array<{ day: string; dateNum: number; isToday: boolean }> = [];
    const now = new Date();
    for (let offset = -2; offset <= 2; offset++) {
      const d = new Date(now);
      d.setDate(now.getDate() + offset);
      items.push({
        day: d.toLocaleDateString("en-US", { weekday: "short" }),
        dateNum: d.getDate(),
        isToday: offset === 0,
      });
    }
    return items;
  }, []);

  // 4. Quick Product Save Handler
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProdName.trim() || !newProdPrice) return;
    setIsSavingProd(true);

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newProdName.trim(),
          sellingPrice: parseFloat(newProdPrice),
          defaultCostPrice: parseFloat(newProdCost || "0"),
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Product "${newProdName}" added successfully.`);
        setIsQuickProductOpen(false);
        setNewProdName("");
        setNewProdPrice("");
        setNewProdCost("");
        window.location.reload();
      } else {
        toast.error(data.error || "Failed to add product");
      }
    } catch {
      toast.error("Network error saving product");
    } finally {
      setIsSavingProd(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header + Pill Timeframe Switcher (Image 3) + Primary CTAs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-foreground tracking-[-0.025em]">
            Dashboard
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {new Date().toLocaleDateString("en-US", {
              weekday: "long",
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 select-none">
          {/* Day | Week | Month | Year Pill Switcher (Image 3) */}
          <div className="inline-flex items-center p-1 rounded-full bg-card border border-border shadow-subtle">
            {(["day", "week", "month", "year"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition-colors ${
                  timeframe === tf
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <Link href="/sales">
            <Button
              variant="primary"
              size="md"
              leftIcon={<ShoppingBag className="w-4 h-4" />}
            >
              New Sale
            </Button>
          </Link>
          <Button
            variant="outline"
            size="md"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => setIsQuickProductOpen(true)}
          >
            Add Product
          </Button>
        </div>
      </div>

      {/* PENDING CANCELLATION REQUESTS QUEUE */}
      {liveCancellationsCount > 0 && (
        <div className="rounded-2xl border-2 border-warning/40 bg-card overflow-hidden shadow-card animate-in fade-in duration-300">
          <CancellationQueueCard
            compact={false}
            onProcessed={() => {
              fetchLiveCancellations();
              router.refresh();
            }}
          />
        </div>
      )}

      {/* 2. 4-Card KPI Bento Row (Obsidian Hero #1 + 3 Monochrome Cards w/ Jump Arrows) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          variant="hero"
          label={`Revenue (${timeframe})`}
          value={formatCurrency(todayStats.revenue, currency)}
          icon={DollarSign}
          href="/reports"
          description={`${todayStats.count} completed orders • Today: ${formatCurrency(todayStats.todayRevenue, currency)}`}
          sparkline={[24, 38, 31, 49, 44, 62]}
        />
        <MetricCard
          label="Cumulative Net Profit"
          value={formatCurrency(summary?.totalNetProfit || 0, currency)}
          icon={TrendingUp}
          href="/reports"
          description={`Gross margin: ${formatCurrency(summary?.totalGrossProfit || 0, currency)}`}
          sparkline={[18, 29, 25, 42, 48, 56]}
        />
        <MetricCard
          label="Customer Receivables"
          value={formatCurrency(attentionItems.totalDebt, currency)}
          icon={Wallet}
          href="/customers"
          variant={attentionItems.totalDebt > 0 ? "amber" : "default"}
          description={`${attentionItems.debtors.length} active debtor${attentionItems.debtors.length === 1 ? "" : "s"} • Overdue: ${formatCurrency(debtSummary.overdueAmount, currency)}`}
        />
        <MetricCard
          label="Active Stock Batches"
          value={activeBatches.length}
          icon={Boxes}
          href="/batches"
          description={`Capital reserve: ${formatCurrency(summary?.allocations?.savings || 0, currency)}`}
          sparkline={[5, 8, 6, 9, 11, Math.max(2, activeBatches.length)]}
        />
      </div>

      {/* 3. Main Analytics Split (8/4 — Monochrome Bar Chart + Weekly Strip & Collection Ring) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-8" padding="lg">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <CardTitle className="text-base">Revenue Overview</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Sales trajectory across selected {timeframe} window
              </p>
            </div>
            <Link
              href="/reports"
              className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Open full reports"
            >
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
          <MonochromeBarChart data={trendData} currency={currency} height={210} />
        </Card>

        <Card className="lg:col-span-4 flex flex-col justify-between gap-4" padding="lg">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">
                {new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </CardTitle>
              <Calendar className="w-4 h-4 text-muted-foreground" />
            </div>

            {/* 5-Day Mini Calendar Strip (Image 3) */}
            <div className="grid grid-cols-5 gap-1.5 pt-1">
              {weekStrip.map((d) => (
                <div
                  key={d.dateNum}
                  className={`flex flex-col items-center justify-center py-2.5 rounded-2xl text-xs transition-colors ${
                    d.isToday
                      ? "bg-primary text-primary-foreground font-bold shadow-xs"
                      : "bg-secondary/60 text-muted-foreground"
                  }`}
                >
                  <span className="text-[10px] opacity-80">{d.day}</span>
                  <span className="text-sm font-bold mt-1 tabular-nums">{d.dateNum}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Collection Rate Progress Ring Card (Image 3) */}
          <div className="p-3.5 rounded-2xl bg-secondary/50 border border-border flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">Cash Collection Rate</p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {formatCurrency(todayStats.collected, currency)} recorded
                {todayStats.legacyUpfront > 0
                  ? ` (+${formatCurrency(todayStats.legacyUpfront, currency)} legacy)`
                  : ""}
              </p>
            </div>
            <MiniProgressRing percent={todayStats.collectionRate} size={56} />
          </div>
        </Card>
      </div>

      {/* Payment Deadlines & Debt Monitor */}
      {debtSummary.totalOutstanding > 0 && (
        <Card padding="none" className="overflow-hidden">
          <CardHeader className="px-5 py-3.5">
            <div className="flex items-center justify-between w-full">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-warning" />
                  <span>Payment Deadlines &amp; Debt Monitor</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Real-time schedule of customer receivables and upcoming collections
                </p>
              </div>
              <Link href="/customers">
                <Button variant="outline" size="sm">
                  View Debtors
                </Button>
              </Link>
            </div>
          </CardHeader>
          <div className="p-4 sm:p-5 grid grid-cols-2 md:grid-cols-4 gap-3 bg-secondary/20 border-t border-border">
            <div className="p-3.5 rounded-xl bg-card border border-border">
              <span className="text-[11px] text-muted-foreground font-medium block">Total Receivables</span>
              <span className="text-base sm:text-lg font-bold text-warning tabular-nums">
                {formatCurrency(debtSummary.totalOutstanding, currency)}
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {attentionItems.debtors.length} active debtors
              </span>
            </div>

            <div className={`p-3.5 rounded-xl border ${debtSummary.overdueCount > 0 ? "bg-destructive/5 border-destructive/25" : "bg-card border-border"}`}>
              <span className="text-[11px] text-muted-foreground font-medium block">Overdue Payments</span>
              <span className={`text-base sm:text-lg font-bold tabular-nums ${debtSummary.overdueCount > 0 ? "text-destructive" : "text-foreground"}`}>
                {formatCurrency(debtSummary.overdueAmount, currency)}
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {debtSummary.overdueCount} {debtSummary.overdueCount === 1 ? "invoice" : "invoices"} overdue ({debtSummary.overdueDebtorsCount} clients)
              </span>
            </div>

            <div className={`p-3.5 rounded-xl border ${debtSummary.dueTodayCount > 0 ? "bg-warning/5 border-warning/25" : "bg-card border-border"}`}>
              <span className="text-[11px] text-muted-foreground font-medium block">Due Today</span>
              <span className={`text-base sm:text-lg font-bold tabular-nums ${debtSummary.dueTodayCount > 0 ? "text-warning" : "text-foreground"}`}>
                {formatCurrency(debtSummary.dueTodayAmount, currency)}
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {debtSummary.dueTodayCount} {debtSummary.dueTodayCount === 1 ? "payment" : "payments"} due today
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-card border border-border">
              <span className="text-[11px] text-muted-foreground font-medium block">Upcoming (7d)</span>
              <span className="text-base sm:text-lg font-bold text-foreground tabular-nums">
                {formatCurrency(debtSummary.upcomingAmount, currency)}
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {debtSummary.upcomingCount} scheduled {debtSummary.upcomingCount === 1 ? "payment" : "payments"}
              </span>
            </div>
          </div>
        </Card>
      )}

      {/* 4. Bottom Bento Row: Recent Transactions Table (Image 1/3) + Attention Watch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-7 overflow-hidden" padding="none">
          <CardHeader className="px-5 py-3.5">
            <div>
              <CardTitle>Recent Transactions</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Latest recorded retail sales</p>
            </div>
            <Link
              href="/sales"
              className="text-xs font-semibold text-foreground hover:opacity-75 flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>

          <div className="divide-y divide-border">
            {sales.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No transactions recorded yet.
              </div>
            ) : (
              sales.slice(0, 5).map((sale) => {
                const name = sale.customer?.name || "Walk-in Client";
                const initials = name
                  .split(" ")
                  .map((p: string) => p[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                const isPaid = sale.paymentStatus === "PAID";
                const isVoid = sale.status === "VOIDED";

                return (
                  <div
                    key={sale.id}
                    className="p-3.5 sm:px-5 flex items-center justify-between gap-3 text-xs hover:bg-secondary/35 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center font-bold text-[11px] text-foreground shrink-0">
                        {initials || "WC"}
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground truncate block">
                          {name}
                        </span>
                        <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono">#{String(sale.id).slice(-5).toUpperCase()}</span>
                          <span>•</span>
                          <span>{sale.saleItems?.length || 1} items</span>
                          <span>•</span>
                          <span>
                            {new Date(sale.saleDate).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-shrink-0">
                      <div className="text-right">
                        <div className="font-bold text-foreground tabular-nums">
                          <Money amount={sale.totalAmount} currency={currency} size="sm" />
                        </div>
                        <div className="text-[10px] text-success font-medium tabular-nums">
                          +{formatCurrency(sale.grossProfit, currency)}
                        </div>
                      </div>
                      <Badge variant={isVoid ? "destructive" : isPaid ? "success" : "warning"}>
                        {isVoid ? "Voided" : isPaid ? "Paid" : "Partial"}
                      </Badge>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card className="lg:col-span-5 overflow-hidden" padding="none">
          <CardHeader className="px-5 py-3.5">
            <div>
              <CardTitle>Attention Watch</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Low stock &amp; overdue credit</p>
            </div>
            <Badge variant="outline">
              {attentionItems.lowStock.length + attentionItems.debtors.length}
            </Badge>
          </CardHeader>

          <div className="divide-y divide-border">
            {attentionItems.lowStock.length === 0 && attentionItems.debtors.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                All stock levels and customer balances look healthy.
              </div>
            ) : (
              <>
                {attentionItems.lowStock.slice(0, 3).map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 sm:px-5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                        <Package className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground truncate block">
                          {item.name}
                        </span>
                        <span className="text-[11px] text-destructive font-medium tabular-nums">
                          {item.remainingStock} left
                        </span>
                      </div>
                    </div>

                    <Link href="/products" className="flex-shrink-0">
                      <Button variant="outline" size="sm">
                        Restock
                      </Button>
                    </Link>
                  </div>
                ))}

                {attentionItems.debtors.slice(0, 3).map((debtor) => (
                  <div
                    key={debtor.id}
                    className="p-3.5 sm:px-5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-warning/10 text-warning flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground truncate block">
                          {debtor.name}
                        </span>
                        <span className="text-[11px] text-warning font-medium tabular-nums">
                          {formatCurrency(debtor.totalOutstandingDebt, currency)} due
                        </span>
                      </div>
                    </div>

                    <Link href="/customers" className="flex-shrink-0">
                      <Button variant="outline" size="sm">
                        Ledger
                      </Button>
                    </Link>
                  </div>
                ))}
              </>
            )}
          </div>
        </Card>
      </div>

      {/* Quick Add Product Sheet */}
      <Sheet
        isOpen={isQuickProductOpen}
        onClose={() => setIsQuickProductOpen(false)}
        title="New Fragrance SKU"
        description="Quickly record a new product into Avencia catalog"
        size="sm"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4 pt-2">
          <Input
            label="Product Name"
            placeholder="e.g. Dior Sauvage Parfum"
            value={newProdName}
            onChange={(e) => setNewProdName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={`Selling Price (${currency})`}
              type="number"
              step="0.01"
              placeholder="0.00"
              value={newProdPrice}
              onChange={(e) => setNewProdPrice(e.target.value)}
              required
            />
            <Input
              label={`Wholesale Cost (${currency})`}
              type="number"
              step="0.01"
              placeholder="0.00"
              value={newProdCost}
              onChange={(e) => setNewProdCost(e.target.value)}
            />
          </div>
          <div className="pt-3 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsQuickProductOpen(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSavingProd}
              className="flex-1"
            >
              Save Product
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
