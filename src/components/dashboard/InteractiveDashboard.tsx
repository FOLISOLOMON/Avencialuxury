"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  Plus,
  ArrowRight,
  Package,
  Users,
  TrendingUp,
  PieChart as PieChartIcon,
  Wallet,
  Receipt,
  Clock,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { MetricCard } from "@/components/ui/MetricCard";
import { AreaCurveChart, DonutChart } from "@/components/ui/SvgCharts";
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

const DONUT_PALETTE = ["#B69A65", "#451E2D", "#B78A83", "#7E5C4B", "#D8C49B"];

const AVATAR_TONES = [
  "bg-[#EFE2DF] text-[#451E2D]",
  "bg-[#F3EBDD] text-[#7A6234]",
  "bg-[#451E2D]/10 text-[#451E2D]",
  "bg-[#B69A65]/20 text-[#5A4725]",
];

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

  const [chartMode, setChartMode] = useState<"revenue" | "orders">("revenue");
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
    } catch {
      // ignore
    }
  }, []);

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

  // Quick Product Form
  const [isQuickProductOpen, setIsQuickProductOpen] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdPrice, setNewProdPrice] = useState("");
  const [newProdCost, setNewProdCost] = useState("");
  const [isSavingProd, setIsSavingProd] = useState(false);

  const validSales = useMemo(
    () => sales.filter((s) => s.status !== "VOIDED" && s.status !== "REFUNDED"),
    [sales]
  );

  const todayStats = useMemo(() => {
    const todayStr = new Date().toISOString().split("T")[0];
    const todaySales = validSales.filter((s) => {
      const sDate = s.saleDate ? new Date(s.saleDate).toISOString().split("T")[0] : "";
      return sDate === todayStr;
    });
    return {
      revenue: todaySales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0),
      count: todaySales.length,
      profit: todaySales.reduce((sum, s) => sum + Number(s.grossProfit || 0), 0),
    };
  }, [validSales]);

  // 7-day daily revenue & order count series
  const dailySeries = useMemo(() => {
    const days: { [dateStr: string]: { label: string; revenue: number; orders: number } } = {};
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split("T")[0];
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      days[key] = { label, revenue: 0, orders: 0 };
    }
    validSales.forEach((s) => {
      const key = s.saleDate ? new Date(s.saleDate).toISOString().split("T")[0] : "";
      if (days[key]) {
        days[key].revenue += Number(s.totalAmount || 0);
        days[key].orders += 1;
      }
    });
    return Object.values(days);
  }, [validSales]);

  const revenueSparkline = useMemo(() => dailySeries.map((d) => d.revenue), [dailySeries]);
  const ordersSparkline = useMemo(() => dailySeries.map((d) => d.orders), [dailySeries]);

  // Sales breakdown by product category (fallback to paymentMethod if no categories)
  const categoryBreakdown = useMemo(() => {
    const prodCategory = new Map<string, string>();
    for (const p of products) {
      prodCategory.set(p.id, p.category?.trim() || "Fragrances");
    }
    const buckets = new Map<string, number>();
    for (const s of validSales) {
      if (Array.isArray(s.saleItems) && s.saleItems.length > 0) {
        for (const item of s.saleItems) {
          const cat = prodCategory.get(item.productId) || item.product?.category || "Fragrances";
          buckets.set(cat, (buckets.get(cat) || 0) + Number(item.revenue || 0));
        }
      } else {
        const key = s.paymentMethod || "Direct";
        buckets.set(key, (buckets.get(key) || 0) + Number(s.totalAmount || 0));
      }
    }
    const sorted = Array.from(buckets.entries())
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);

    const top = sorted.slice(0, 4);
    const restTotal = sorted.slice(4).reduce((s, [, v]) => s + v, 0);
    if (restTotal > 0) top.push(["Others", restTotal]);

    return top.map(([label, value], idx) => ({
      label,
      value: Math.round(value * 100) / 100,
      color: DONUT_PALETTE[idx % DONUT_PALETTE.length],
    }));
  }, [validSales, products]);

  // Top Selling Products
  const topProducts = useMemo(() => {
    const map = new Map<string, { id: string; name: string; units: number; revenue: number; stock: number }>();
    const prodMap = new Map(products.map((p) => [p.id, p]));
    for (const s of validSales) {
      for (const item of s.saleItems || []) {
        const pid = item.productId || item.product?.id || item.id;
        const p = prodMap.get(pid);
        const name = item.product?.name || p?.name || "Fragrance";
        const cur = map.get(pid) || {
          id: pid,
          name,
          units: 0,
          revenue: 0,
          stock: p?.remainingStock ?? 0,
        };
        cur.units += Number(item.quantity || 0);
        cur.revenue += Number(item.revenue || 0);
        map.set(pid, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [validSales, products]);

  // Needs Attention (Low Stock & Debt)
  const attentionItems = useMemo(() => {
    const lowStock = products.filter((p) => {
      const stock = p.remainingStock ?? 0;
      const threshold = p.lowStockThreshold ?? settings?.lowStockThreshold ?? 3;
      return stock <= threshold;
    });
    const debtors = customers.filter((c) => Number(c.totalOutstandingDebt || 0) > 0);
    const totalDebt = debtors.reduce((sum, c) => sum + Number(c.totalOutstandingDebt || 0), 0);
    return { lowStock, debtors, totalDebt };
  }, [products, customers, settings]);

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
        router.refresh();
      } else {
        toast.error(data.error || "Failed to add product");
      }
    } catch {
      toast.error("Network error saving product");
    } finally {
      setIsSavingProd(false);
    }
  };

  const totalRevenue = Number(summary?.totalRevenue || 0);
  const totalNetProfit = Number(summary?.totalNetProfit || 0);
  const totalGrossProfit = Number(summary?.totalGrossProfit || 0);

  return (
    <div className="space-y-6">
      {/* 1. Reference Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground">
            Sales Dashboard
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track your fragrance sales, profit margins, and stock performance in real time.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap select-none">
          <Button
            variant="outline"
            size="md"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => setIsQuickProductOpen(true)}
            className="rounded-full"
          >
            Add SKU
          </Button>
          <Link href="/reports">
            <Button variant="outline" size="md" className="rounded-full">
              Reports
            </Button>
          </Link>
          <Link href="/sales">
            <Button
              variant="primary"
              size="md"
              leftIcon={<ShoppingBag className="w-4 h-4" />}
              className="rounded-full px-5"
            >
              + New Sale
            </Button>
          </Link>
        </div>
      </div>

      {/* Pending Worker Cancellation Queue */}
      {liveCancellationsCount > 0 && (
        <div className="rounded-2xl border-2 border-[#B69A65]/60 bg-card overflow-hidden shadow-md">
          <CancellationQueueCard
            compact={false}
            onProcessed={() => {
              fetchLiveCancellations();
              router.refresh();
            }}
          />
        </div>
      )}

      {/* 2. Row 1 — 4-Card KPI Strip (Hero Bordeaux + 3 Ivory Cards matching Reference) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          variant="hero"
          label="Total Revenue"
          value={formatCurrency(totalRevenue, currency)}
          icon={Wallet}
          sparkline={revenueSparkline}
          trend={{
            value: `+${formatCurrency(todayStats.revenue, currency)}`,
            label: "today",
            isPositive: true,
          }}
          onClick={() => router.push("/sales")}
        />
        <MetricCard
          label="Total Orders"
          value={validSales.length}
          icon={Receipt}
          sparkline={ordersSparkline}
          trend={{
            value: `${todayStats.count}`,
            label: "orders today",
            isPositive: true,
          }}
          onClick={() => router.push("/sales")}
        />
        <MetricCard
          variant="rose"
          label="Customers"
          value={customers.length}
          icon={Users}
          sparkline={[4, 7, 6, 9, 11, Math.max(customers.length, 12)]}
          trend={{
            value: formatCurrency(attentionItems.totalDebt, currency),
            label: `${attentionItems.debtors.length} open receivables`,
            isPositive: attentionItems.totalDebt > 0 ? null : true,
          }}
          onClick={() => router.push("/customers")}
        />
        <MetricCard
          label="Net Profit"
          value={formatCurrency(totalNetProfit, currency)}
          icon={TrendingUp}
          sparkline={revenueSparkline.map((v) => Math.max(0, v * 0.32))}
          trend={{
            value: formatCurrency(totalGrossProfit, currency),
            label: "gross margin",
            isPositive: totalNetProfit >= 0,
          }}
          onClick={() => router.push("/profit")}
        />
      </div>

      {/* 3. Row 2 — Revenue Overview (8 cols) + Sales by Category Donut (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="w-4 h-4 text-[#B69A65]" />
                <span>Revenue Overview</span>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                7-day live retail sales &amp; order velocity
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-full bg-secondary border border-border/70 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setChartMode("revenue")}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  chartMode === "revenue"
                    ? "bg-[#451E2D] text-[#F3EBDD]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Revenue
              </button>
              <button
                type="button"
                onClick={() => setChartMode("orders")}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  chartMode === "orders"
                    ? "bg-[#451E2D] text-[#F3EBDD]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Orders
              </button>
            </div>
          </div>

          <AreaCurveChart
            data={dailySeries.map((d) => ({
              label: d.label,
              value: chartMode === "revenue" ? d.revenue : d.orders,
            }))}
            isCurrency={chartMode === "revenue"}
            currency={currency}
            height={200}
          />
        </Card>

        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <PieChartIcon className="w-4 h-4 text-[#451E2D] dark:text-[#B69A65]" />
                <span>Sales by Category</span>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Revenue mix breakdown</p>
            </div>
            <Link href="/reports" className="text-xs font-semibold text-[#7A6234] hover:underline">
              Details
            </Link>
          </div>
          <div className="my-auto">
            <DonutChart
              data={categoryBreakdown}
              totalLabel="Total Sales"
              currency={currency}
              size={148}
            />
          </div>
        </Card>
      </div>

      {/* 4. Row 3 — 3-Card Bottom Strip (Top Products, Recent Orders, Stock & Receivables Watch) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top Selling Products */}
        <Card padding="none" className="overflow-hidden">
          <CardHeader className="px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-[#B69A65]" />
              <CardTitle>Top Selling Products</CardTitle>
            </div>
            <Link
              href="/products"
              className="text-xs font-semibold text-[#7A6234] hover:underline flex items-center gap-1"
            >
              View All <ArrowRight className="w-3 h-3" />
            </Link>
          </CardHeader>
          <div className="divide-y divide-border/70">
            {topProducts.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">No product sales yet.</div>
            ) : (
              topProducts.map((item) => (
                <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-secondary flex items-center justify-center text-[#451E2D] font-bold shrink-0">
                      {item.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{item.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {item.units} units · {item.stock} in stock
                      </div>
                    </div>
                  </div>
                  <div className="font-bold text-foreground tabular-nums shrink-0">
                    {formatCurrency(item.revenue, currency)}
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Recent Orders with Monogram Avatars */}
        <Card padding="none" className="overflow-hidden">
          <CardHeader className="px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[#451E2D] dark:text-[#B69A65]" />
              <CardTitle>Recent Orders</CardTitle>
            </div>
            <Link
              href="/sales"
              className="text-xs font-semibold text-[#7A6234] hover:underline flex items-center gap-1"
            >
              View All <ArrowRight className="w-3 h-3" />
            </Link>
          </CardHeader>
          <div className="divide-y divide-border/70">
            {validSales.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">No recent orders yet.</div>
            ) : (
              validSales.slice(0, 5).map((sale, idx) => {
                const name = sale.customer?.name || "Walk-in Client";
                const initials = name
                  .split(" ")
                  .map((n: string) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                const statusBadge =
                  sale.status === "COMPLETED"
                    ? "success"
                    : sale.status === "PARTIAL"
                      ? "warning"
                      : "info";

                return (
                  <div key={sale.id} className="px-5 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${AVATAR_TONES[idx % AVATAR_TONES.length]}`}
                      >
                        {initials || "WL"}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          #{sale.id.slice(-6).toUpperCase()}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-foreground tabular-nums">
                        {formatCurrency(sale.totalAmount, currency)}
                      </span>
                      <Badge variant={statusBadge}>{sale.status}</Badge>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Receivables & Stock Watch */}
        <Card padding="none" className="overflow-hidden">
          <CardHeader className="px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#B78A83]" />
              <CardTitle>Attention Watch</CardTitle>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {activeBatches.length} active batches
            </span>
          </CardHeader>
          <div className="divide-y divide-border/70">
            {attentionItems.lowStock.length === 0 && attentionItems.debtors.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Stock levels &amp; receivables are healthy.
              </div>
            ) : (
              <>
                {attentionItems.lowStock.slice(0, 3).map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{item.name}</div>
                      <div className="text-[11px] text-destructive font-medium">
                        {item.remainingStock ?? 0} units remaining
                      </div>
                    </div>
                    <Link href="/products">
                      <Button variant="outline" size="sm" className="rounded-full">
                        Restock
                      </Button>
                    </Link>
                  </div>
                ))}
                {attentionItems.debtors.slice(0, 2).map((d) => (
                  <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{d.name}</div>
                      <div className="text-[11px] text-warning font-medium">
                        Owes {formatCurrency(d.totalOutstandingDebt, currency)}
                      </div>
                    </div>
                    <Link href="/customers">
                      <Button variant="outline" size="sm" className="rounded-full">
                        Collect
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
            <Button type="button" variant="outline" onClick={() => setIsQuickProductOpen(false)} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSavingProd} className="flex-1">
              Save Product
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
