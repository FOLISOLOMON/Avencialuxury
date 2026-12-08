"use client";

import { useState, useEffect, useMemo } from "react";
import { cn, formatCurrency } from "@/lib/utils";
import {
  Button,
  Card,
  MetricCard,
  Badge,
  Money,
  DateRangeBar,
  QuickDateRange,
  Pagination,
  usePagination,
} from "@/components/ui";
import {
  AnimatedTrendChart,
  AnimatedDonutChart,
  ProfitabilityWaterfall,
  type TrendBucket,
  type DonutSlice,
} from "@/components/reports/ReportCharts";
import {
  exportExecutiveReportPdf,
  exportExecutiveReportCsv,
  type ExecutiveReportPayload,
} from "@/lib/reports/exportReport";
import {
  BarChart3,
  Download,
  FileText,
  Receipt,
  PiggyBank,
  TrendingUp,
  DollarSign,
  Landmark,
  RefreshCw,
  PieChart,
  LineChart,
  Layers,
} from "lucide-react";
import { WeeklyCollectionsSection } from "@/components/reports/WeeklyCollectionsSection";

interface SaleItem {
  id: string;
  quantity: number;
  unitPrice: number;
  revenue: number;
  cost: number;
  profit: number;
  batchId?: string | null;
  batch?: { id: string; reference: string } | null;
  product: { id?: string; name: string; sku: string | null };
}

interface Sale {
  id: string;
  saleDate: string;
  totalAmount: number;
  grossProfit: number;
  paymentMethod: string;
  status: string;
  saleItems: SaleItem[];
}

interface Product {
  id: string;
  name: string;
  sku?: string | null;
  category: string | null;
  remainingStock: number;
  lowStockThreshold?: number;
  isLowStock?: boolean;
  sellingPriceNum: number;
  defaultCostPriceNum: number;
  stockCostValue?: number;
}

interface Expense {
  id: string;
  category: string;
  amount: number;
  description: string;
  expenseDate: string;
  batchId?: string | null;
  batch?: { id?: string; reference: string } | null;
}

interface BatchItemSummary {
  id: string;
  quantityPurchased: number;
  quantityRemaining: number;
  unitCost: number;
  totalCost: number;
  product?: { id: string; name: string; sku: string | null } | null;
}

interface BatchSummary {
  id: string;
  reference: string;
  purchaseDate: string;
  status: "ACTIVE" | "COMPLETED" | "ARCHIVED";
  purchaseCost: number;
  additionalCosts: number;
  totalInvestment: number;
  supplier?: { id: string; name: string } | null;
  batchItems?: BatchItemSummary[];
}

interface DateWindow {
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  label: string;
}

const CHART_PALETTE = [
  "#71717A",
  "#10B981",
  "#A1A1AA",
  "#F59E0B",
  "#52525B",
  "#EF4444",
];

function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

function endOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(23, 59, 59, 999);
  return c;
}

function fmtShortDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getDateWindow(
  range: QuickDateRange,
  customStart: string,
  customEnd: string
): DateWindow {
  const now = new Date();

  if (range === "TODAY") {
    const start = startOfDay(now);
    const end = endOfDay(now);
    const prev = new Date(start);
    prev.setDate(prev.getDate() - 1);
    return {
      start,
      end,
      prevStart: startOfDay(prev),
      prevEnd: endOfDay(prev),
      label: `Today (${fmtShortDate(start)})`,
    };
  }

  if (range === "YESTERDAY") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const prev = new Date(y);
    prev.setDate(prev.getDate() - 1);
    return {
      start: startOfDay(y),
      end: endOfDay(y),
      prevStart: startOfDay(prev),
      prevEnd: endOfDay(prev),
      label: `Yesterday (${fmtShortDate(y)})`,
    };
  }

  if (range === "THIS_WEEK") {
    const day = now.getDay();
    const diffToMon = (day + 6) % 7;
    const start = startOfDay(now);
    start.setDate(start.getDate() - diffToMon);
    const end = endOfDay(now);
    const prevStart = new Date(start);
    prevStart.setDate(prevStart.getDate() - 7);
    const prevEnd = new Date(start);
    prevEnd.setMilliseconds(-1);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `This Week (${fmtShortDate(start)} – ${fmtShortDate(end)})`,
    };
  }

  if (range === "LAST_WEEK") {
    const day = now.getDay();
    const diffToMon = (day + 6) % 7;
    const thisMon = startOfDay(now);
    thisMon.setDate(thisMon.getDate() - diffToMon);
    const start = new Date(thisMon);
    start.setDate(start.getDate() - 7);
    const end = endOfDay(new Date(thisMon.getTime() - 86400000));
    const prevStart = new Date(start);
    prevStart.setDate(prevStart.getDate() - 7);
    const prevEnd = new Date(start.getTime() - 1);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `Last Week (${fmtShortDate(start)} – ${fmtShortDate(end)})`,
    };
  }

  if (range === "LAST_7_DAYS") {
    const start = startOfDay(now);
    start.setDate(start.getDate() - 6);
    const end = endOfDay(now);
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = startOfDay(new Date(start.getTime() - 7 * 86400000));
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `Last 7 Days (${fmtShortDate(start)} – ${fmtShortDate(end)})`,
    };
  }

  if (range === "LAST_MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    const prevStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0);
    const prevEnd = new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59, 999);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `Last Month (${start.toLocaleDateString("en-US", { month: "long", year: "numeric" })})`,
    };
  }

  if (range === "THIS_YEAR") {
    const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    const prevStart = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
    const prevEnd = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `Year ${now.getFullYear()}`,
    };
  }

  if (range === "CUSTOM" && customStart && customEnd) {
    const start = startOfDay(new Date(customStart));
    const end = endOfDay(new Date(customEnd));
    const spanMs = Math.max(86400000, end.getTime() - start.getTime() + 1);
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = new Date(start.getTime() - spanMs);
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: `${fmtShortDate(start)} – ${fmtShortDate(end)}`,
    };
  }

  // Default: THIS_MONTH
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  return {
    start,
    end,
    prevStart,
    prevEnd,
    label: `This Month (${start.toLocaleDateString("en-US", { month: "long", year: "numeric" })})`,
  };
}

function calcTrend(curr: number, prev: number) {
  if (prev === 0 && curr === 0) return undefined;
  if (prev === 0) {
    return {
      value: "+100%",
      isPositive: curr > 0 ? true : false,
      label: "vs prior period",
    };
  }
  const pct = Math.round(((curr - prev) / Math.abs(prev)) * 100);
  return {
    value: `${pct > 0 ? "+" : ""}${pct}%`,
    isPositive: pct > 0 ? true : pct < 0 ? false : null,
    label: "vs prior period",
  };
}

function scopeSalesToBatch(salesList: Sale[], batchId: string): Sale[] {
  if (batchId === "ALL") return salesList;
  const scoped: Sale[] = [];
  for (const s of salesList) {
    const matching = (s.saleItems || []).filter(
      (it) => (it.batchId || it.batch?.id) === batchId
    );
    if (matching.length === 0) continue;
    const rev = matching.reduce((sum, it) => sum + Number(it.revenue || 0), 0);
    const prof = matching.reduce((sum, it) => sum + Number(it.profit || 0), 0);
    scoped.push({
      ...s,
      saleItems: matching,
      totalAmount: rev,
      grossProfit: prof,
    });
  }
  return scoped;
}

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState<"overview" | "collections">("overview");
  const [dateRange, setDateRange] = useState<QuickDateRange>("THIS_MONTH");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState<string>("ALL");
  const [chartMode, setChartMode] = useState<"area" | "bars">("area");
  const [donutTab, setDonutTab] = useState<"payment" | "category" | "expenses">("payment");

  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [batches, setBatches] = useState<BatchSummary[]>([]);

  const fetchReportData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [salesRes, prodRes, expRes, batchRes] = await Promise.all([
        fetch("/api/sales"),
        fetch("/api/products"),
        fetch("/api/expenses"),
        fetch("/api/batches?status=ALL"),
      ]);

      const [salesJson, prodJson, expJson, batchJson] = await Promise.all([
        salesRes.json(),
        prodRes.json(),
        expRes.json(),
        batchRes.json().catch(() => ({ success: false })),
      ]);

      if (salesJson.success) setSales(salesJson.data || []);
      if (prodJson.success) setProducts(prodJson.data || []);
      if (expJson.success) setExpenses(expJson.data || []);
      if (batchJson && batchJson.success) setBatches(batchJson.data || []);
    } catch (err: any) {
      setError(err.message || "Failed to load report analytics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReportData();
  }, []);

  const windowRange = useMemo(
    () => getDateWindow(dateRange, customStart, customEnd),
    [dateRange, customStart, customEnd]
  );

  const selectedBatch = useMemo(
    () => (selectedBatchId === "ALL" ? null : batches.find((b) => b.id === selectedBatchId) || null),
    [batches, selectedBatchId]
  );

  const scopeLabel = selectedBatch
    ? `Batch: ${selectedBatch.reference} (${selectedBatch.status})`
    : "All Batches (Company-Wide)";

  // Un-scoped current-window sales & expenses (used for batch comparison table)
  const windowSalesAll = useMemo(
    () =>
      sales.filter((s) => {
        if (s.status === "VOIDED") return false;
        const d = new Date(s.saleDate);
        return d >= windowRange.start && d <= windowRange.end;
      }),
    [sales, windowRange]
  );

  const windowExpensesAll = useMemo(
    () =>
      expenses.filter((e) => {
        const d = new Date(e.expenseDate);
        return d >= windowRange.start && d <= windowRange.end;
      }),
    [expenses, windowRange]
  );

  // Scoped sales & expenses (exact FIFO batch item attribution when a batch is selected)
  const filteredSales = useMemo(
    () => scopeSalesToBatch(windowSalesAll, selectedBatchId),
    [windowSalesAll, selectedBatchId]
  );

  const prevSales = useMemo(() => {
    const windowPrev = sales.filter((s) => {
      if (s.status === "VOIDED") return false;
      const d = new Date(s.saleDate);
      return d >= windowRange.prevStart && d <= windowRange.prevEnd;
    });
    return scopeSalesToBatch(windowPrev, selectedBatchId);
  }, [sales, windowRange, selectedBatchId]);

  const filteredExpenses = useMemo(() => {
    if (selectedBatchId === "ALL") return windowExpensesAll;
    return windowExpensesAll.filter(
      (e) => (e.batchId || e.batch?.id) === selectedBatchId
    );
  }, [windowExpensesAll, selectedBatchId]);

  const prevExpenses = useMemo(
    () =>
      expenses.filter((e) => {
        const d = new Date(e.expenseDate);
        const inWindow = d >= windowRange.prevStart && d <= windowRange.prevEnd;
        if (!inWindow) return false;
        if (selectedBatchId === "ALL") return true;
        return (e.batchId || e.batch?.id) === selectedBatchId;
      }),
    [expenses, windowRange, selectedBatchId]
  );

  // Executive KPIs
  const totalRevenue = useMemo(
    () => filteredSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0),
    [filteredSales]
  );
  const totalGrossProfit = useMemo(
    () => filteredSales.reduce((sum, s) => sum + Number(s.grossProfit || 0), 0),
    [filteredSales]
  );
  const totalCogs = Math.max(0, totalRevenue - totalGrossProfit);
  const totalExpensesAmt = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [filteredExpenses]
  );
  const netRealizedProfit = totalGrossProfit - totalExpensesAmt;

  const validSalesCount = filteredSales.length;
  const avgOrderValue = validSalesCount > 0 ? totalRevenue / validSalesCount : 0;
  const profitMarginPercent =
    totalRevenue > 0 ? Math.round((totalGrossProfit / totalRevenue) * 100) : 0;

  // Previous period comparison KPIs
  const prevRevenue = useMemo(
    () => prevSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0),
    [prevSales]
  );
  const prevGrossProfit = useMemo(
    () => prevSales.reduce((sum, s) => sum + Number(s.grossProfit || 0), 0),
    [prevSales]
  );
  const prevExpensesAmt = useMemo(
    () => prevExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [prevExpenses]
  );
  const prevNetProfit = prevGrossProfit - prevExpensesAmt;

  // Dynamic Chart Buckets matching selected Date Range
  const trendSeries = useMemo<TrendBucket[]>(() => {
    if (dateRange === "TODAY" || dateRange === "YESTERDAY") {
      // 6 intraday 4-hour blocks
      const labels = ["12am", "4am", "8am", "12pm", "4pm", "8pm"];
      const buckets: TrendBucket[] = labels.map((lbl, idx) => ({
        label: lbl,
        fullLabel: `${lbl} – ${idx === 5 ? "12am" : labels[idx + 1]}`,
        revenue: 0,
        profit: 0,
        orders: 0,
      }));
      filteredSales.forEach((s) => {
        const h = new Date(s.saleDate).getHours();
        const b = Math.min(5, Math.floor(h / 4));
        buckets[b].revenue += Number(s.totalAmount || 0);
        buckets[b].profit += Number(s.grossProfit || 0);
        buckets[b].orders += 1;
      });
      return buckets;
    }

    if (dateRange === "THIS_YEAR") {
      const year = windowRange.start.getFullYear();
      const buckets: TrendBucket[] = Array.from({ length: 12 }, (_, m) => {
        const ref = new Date(year, m, 1);
        return {
          label: ref.toLocaleDateString("en-US", { month: "short" }),
          fullLabel: ref.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
          revenue: 0,
          profit: 0,
          orders: 0,
        };
      });
      filteredSales.forEach((s) => {
        const m = new Date(s.saleDate).getMonth();
        buckets[m].revenue += Number(s.totalAmount || 0);
        buckets[m].profit += Number(s.grossProfit || 0);
        buckets[m].orders += 1;
      });
      return buckets;
    }

    // Daily buckets across window (or capped weekly buckets if custom range > 45 days)
    const spanDays = Math.max(
      1,
      Math.ceil((windowRange.end.getTime() - windowRange.start.getTime() + 1) / 86400000)
    );

    if (spanDays > 45) {
      const weeks = Math.min(16, Math.ceil(spanDays / 7));
      const buckets: TrendBucket[] = Array.from({ length: weeks }, (_, wIdx) => {
        const wStart = new Date(windowRange.start.getTime() + wIdx * 7 * 86400000);
        return {
          label: wStart.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
          fullLabel: `Week of ${fmtShortDate(wStart)}`,
          revenue: 0,
          profit: 0,
          orders: 0,
        };
      });
      filteredSales.forEach((s) => {
        const diffDays = Math.floor(
          (new Date(s.saleDate).getTime() - windowRange.start.getTime()) / 86400000
        );
        const idx = Math.min(weeks - 1, Math.max(0, Math.floor(diffDays / 7)));
        buckets[idx].revenue += Number(s.totalAmount || 0);
        buckets[idx].profit += Number(s.grossProfit || 0);
        buckets[idx].orders += 1;
      });
      return buckets;
    }

    const buckets: TrendBucket[] = [];
    const lookup = new Map<string, number>();
    for (let i = 0; i < spanDays; i++) {
      const d = new Date(windowRange.start);
      d.setDate(d.getDate() + i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      lookup.set(key, i);
      buckets.push({
        label:
          spanDays <= 7
            ? d.toLocaleDateString("en-US", { weekday: "short" })
            : String(d.getDate()),
        fullLabel: d.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        revenue: 0,
        profit: 0,
        orders: 0,
      });
    }

    filteredSales.forEach((s) => {
      const d = new Date(s.saleDate);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const idx = lookup.get(key);
      if (idx !== undefined) {
        buckets[idx].revenue += Number(s.totalAmount || 0);
        buckets[idx].profit += Number(s.grossProfit || 0);
        buckets[idx].orders += 1;
      }
    });

    return buckets;
  }, [dateRange, windowRange, filteredSales]);

  // Payment Method Breakdown
  const paymentBreakdown = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    filteredSales.forEach((s) => {
      const method = (s.paymentMethod || "OTHER").replace(/_/g, " ");
      if (!map[method]) map[method] = { count: 0, amount: 0 };
      map[method].count += 1;
      map[method].amount += Number(s.totalAmount || 0);
    });
    const entries = Object.entries(map).sort((a, b) => b[1].amount - a[1].amount);
    const total = entries.reduce((sum, [, v]) => sum + v.amount, 0) || 1;
    return entries.map(([method, v]) => ({
      method,
      count: v.count,
      amount: v.amount,
      sharePercent: Math.round((v.amount / total) * 100),
    }));
  }, [filteredSales]);

  // Product Category Lookup Map
  const productLookup = useMemo(() => {
    const byId = new Map<string, Product>();
    const byName = new Map<string, Product>();
    products.forEach((p) => {
      byId.set(p.id, p);
      byName.set(p.name.toLowerCase(), p);
    });
    return { byId, byName };
  }, [products]);

  // Category Share Breakdown
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    filteredSales.forEach((s) => {
      (s.saleItems || []).forEach((item) => {
        const match =
          (item.product?.id ? productLookup.byId.get(item.product.id) : undefined) ??
          (item.product?.name ? productLookup.byName.get(item.product.name.toLowerCase()) : undefined);
        const category = match?.category || "Perfumes";
        if (!map[category]) map[category] = { count: 0, amount: 0 };
        map[category].count += Number(item.quantity || 0);
        map[category].amount += Number(item.revenue || 0);
      });
    });
    return Object.entries(map)
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([category, v]) => ({ category, ...v }));
  }, [filteredSales, productLookup]);

  // Expense Category Breakdown
  const expenseCategories = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    filteredExpenses.forEach((e) => {
      const cat = e.category || "OTHER";
      if (!map[cat]) map[cat] = { count: 0, amount: 0 };
      map[cat].count += 1;
      map[cat].amount += Number(e.amount || 0);
    });
    const entries = Object.entries(map).sort((a, b) => b[1].amount - a[1].amount);
    const total = entries.reduce((sum, [, v]) => sum + v.amount, 0) || 1;
    return entries.map(([category, v]) => ({
      category,
      count: v.count,
      amount: v.amount,
      sharePercent: Math.round((v.amount / total) * 100),
    }));
  }, [filteredExpenses]);

  // Active Donut Slices
  const activeDonutData = useMemo<{
    slices: DonutSlice[];
    centerLabel: string;
    emptyMessage: string;
  }>(() => {
    if (donutTab === "payment") {
      return {
        slices: paymentBreakdown.map((p, idx) => ({
          label: p.method,
          value: p.amount,
          count: p.count,
          color: CHART_PALETTE[idx % CHART_PALETTE.length],
        })),
        centerLabel: "Payments",
        emptyMessage: "No sales payments recorded in this period",
      };
    }
    if (donutTab === "category") {
      return {
        slices: categoryBreakdown.map((c, idx) => ({
          label: c.category,
          value: c.amount,
          count: c.count,
          color: CHART_PALETTE[idx % CHART_PALETTE.length],
        })),
        centerLabel: "Categories",
        emptyMessage: "No category sales data in this period",
      };
    }
    return {
      slices: expenseCategories.map((e, idx) => ({
        label: e.category,
        value: e.amount,
        count: e.count,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      })),
      centerLabel: "Expenses",
      emptyMessage: "No operating expenses recorded for this period",
    };
  }, [donutTab, paymentBreakdown, categoryBreakdown, expenseCategories]);

  // Top-Selling Products Leaderboard
  const topProducts = useMemo(() => {
    const map: Record<
      string,
      {
        name: string;
        sku: string;
        unitsSold: number;
        revenue: number;
        cost: number;
        profit: number;
      }
    > = {};

    filteredSales.forEach((s) => {
      (s.saleItems || []).forEach((item) => {
        const key = item.product?.name || item.id;
        if (!map[key]) {
          map[key] = {
            name: item.product?.name || "Perfume",
            sku: item.product?.sku || "-",
            unitsSold: 0,
            revenue: 0,
            cost: 0,
            profit: 0,
          };
        }
        map[key].unitsSold += Number(item.quantity || 0);
        map[key].revenue += Number(item.revenue || 0);
        map[key].cost += Number(item.cost || 0);
        map[key].profit += Number(item.profit || 0);
      });
    });

    return Object.values(map)
      .sort((a, b) => b.revenue - a.revenue)
      .map((p) => ({
        ...p,
        marginPercent: p.revenue > 0 ? Math.round((p.profit / p.revenue) * 100) : 0,
      }));
  }, [filteredSales]);

  // Unconditional pagination hooks
  const topProductsPg = usePagination(topProducts, 8);

  // Batch-by-Batch Performance Comparison (always computed for current period)
  const batchComparison = useMemo(() => {
    const revByBatch = new Map<string, { revenue: number; profit: number }>();
    windowSalesAll.forEach((s) => {
      (s.saleItems || []).forEach((it) => {
        const bId = it.batchId || it.batch?.id;
        if (!bId) return;
        const prev = revByBatch.get(bId) || { revenue: 0, profit: 0 };
        prev.revenue += Number(it.revenue || 0);
        prev.profit += Number(it.profit || 0);
        revByBatch.set(bId, prev);
      });
    });

    const expByBatch = new Map<string, number>();
    windowExpensesAll.forEach((e) => {
      const bId = e.batchId || e.batch?.id;
      if (!bId) return;
      expByBatch.set(bId, (expByBatch.get(bId) || 0) + Number(e.amount || 0));
    });

    return batches
      .map((b) => {
        const items = b.batchItems || [];
        const purchasedUnits = items.reduce((s, i) => s + Number(i.quantityPurchased || 0), 0);
        const remainingUnits = items.reduce((s, i) => s + Number(i.quantityRemaining || 0), 0);
        const soldUnits = Math.max(0, purchasedUnits - remainingUnits);
        const sellThroughPct = purchasedUnits > 0 ? Math.round((soldUnits / purchasedUnits) * 100) : 0;
        const stats = revByBatch.get(b.id) || { revenue: 0, profit: 0 };
        const linkedExpenses = expByBatch.get(b.id) || 0;
        const marginPercent = stats.revenue > 0 ? Math.round((stats.profit / stats.revenue) * 100) : 0;
        const netProfit = stats.profit - linkedExpenses;

        return {
          id: b.id,
          reference: b.reference,
          status: b.status,
          supplierName: b.supplier?.name || null,
          purchasedUnits,
          remainingUnits,
          soldUnits,
          sellThroughPct,
          totalInvestment: Number(b.totalInvestment || 0),
          revenue: stats.revenue,
          profit: stats.profit,
          marginPercent,
          linkedExpenses,
          netProfit,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.totalInvestment - a.totalInvestment);
  }, [batches, windowSalesAll, windowExpensesAll]);

  const batchPg = usePagination(batchComparison, 6);

  // Inventory Valuation & Stock Health (Scoped to batch when selected)
  const scopedStockLines = useMemo(() => {
    if (selectedBatch) {
      return (selectedBatch.batchItems || []).map((bi) => {
        const match =
          (bi.product?.id ? productLookup.byId.get(bi.product.id) : undefined) ??
          (bi.product?.name ? productLookup.byName.get(bi.product.name.toLowerCase()) : undefined);
        const rem = Number(bi.quantityRemaining || 0);
        const uCost = Number(bi.unitCost || match?.defaultCostPriceNum || 0);
        const sPrice = Number(match?.sellingPriceNum || 0);
        return {
          name: bi.product?.name || "Perfume",
          category: match?.category || "Perfumes",
          remainingStock: rem,
          threshold: match?.lowStockThreshold ?? 3,
          isLowStock: match?.isLowStock ?? false,
          costValue: rem * uCost,
          retailValue: rem * sPrice,
        };
      });
    }
    return products.map((p) => {
      const rem = Number(p.remainingStock || 0);
      return {
        name: p.name,
        category: p.category || "Perfumes",
        remainingStock: rem,
        threshold: p.lowStockThreshold ?? 3,
        isLowStock: Boolean(p.isLowStock),
        costValue:
          p.stockCostValue !== undefined
            ? Number(p.stockCostValue)
            : rem * Number(p.defaultCostPriceNum || 0),
        retailValue: rem * Number(p.sellingPriceNum || 0),
      };
    });
  }, [selectedBatch, products, productLookup]);

  const totalStockUnits = useMemo(
    () => scopedStockLines.reduce((sum, l) => sum + l.remainingStock, 0),
    [scopedStockLines]
  );
  const totalStockCostValuation = useMemo(
    () => scopedStockLines.reduce((sum, l) => sum + l.costValue, 0),
    [scopedStockLines]
  );
  const totalStockPotentialRetail = useMemo(
    () => scopedStockLines.reduce((sum, l) => sum + l.retailValue, 0),
    [scopedStockLines]
  );
  const unrealizedMarginPotential = Math.max(
    0,
    totalStockPotentialRetail - totalStockCostValuation
  );

  const stockHealth = useMemo(() => {
    let outOfStock = 0;
    let lowStock = 0;
    let healthy = 0;
    const watchlist: Array<{
      name: string;
      category: string;
      remainingStock: number;
      costValue: number;
    }> = [];

    scopedStockLines.forEach((p) => {
      if (p.remainingStock <= 0) {
        outOfStock += 1;
        watchlist.push({
          name: p.name,
          category: p.category,
          remainingStock: p.remainingStock,
          costValue: 0,
        });
      } else if (p.isLowStock || p.remainingStock <= p.threshold) {
        lowStock += 1;
        watchlist.push({
          name: p.name,
          category: p.category,
          remainingStock: p.remainingStock,
          costValue: p.costValue,
        });
      } else {
        healthy += 1;
      }
    });

    const total = Math.max(1, scopedStockLines.length);
    return {
      outOfStock,
      lowStock,
      healthy,
      healthyPct: Math.round((healthy / total) * 100),
      lowPct: Math.round((lowStock / total) * 100),
      outPct: Math.round((outOfStock / total) * 100),
      watchlist: watchlist.sort((a, b) => a.remainingStock - b.remainingStock),
    };
  }, [scopedStockLines]);

  const buildReportPayload = (): ExecutiveReportPayload => ({
    periodLabel: windowRange.label,
    scopeLabel,
    generatedAt: new Date(),
    currency: "GHS",
    summary: {
      totalRevenue,
      totalCogs,
      totalGrossProfit,
      grossMarginPercent: profitMarginPercent,
      totalExpenses: totalExpensesAmt,
      netProfit: netRealizedProfit,
      validSalesCount,
      avgOrderValue,
    },
    paymentBreakdown,
    topProducts,
    expenseCategories,
    expenseItems: filteredExpenses.map((e) => ({
      date: fmtShortDate(new Date(e.expenseDate)),
      category: e.category || "OTHER",
      description: e.description || "-",
      amount: Number(e.amount || 0),
    })),
    inventory: {
      totalUnits: totalStockUnits,
      skuCount: scopedStockLines.length,
      costValuation: totalStockCostValuation,
      retailValue: totalStockPotentialRetail,
      unrealizedMargin: unrealizedMarginPotential,
      lowStockCount: stockHealth.lowStock,
      outOfStockCount: stockHealth.outOfStock,
      watchlist: stockHealth.watchlist,
    },
    batchComparison: selectedBatchId === "ALL" ? batchComparison : undefined,
  });

  const handleExportPdf = () => {
    setExportingPdf(true);
    try {
      exportExecutiveReportPdf(buildReportPayload());
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = () => {
    exportExecutiveReportCsv(buildReportPayload());
  };

  const animKey = `${dateRange}-${selectedBatchId}-${customStart}-${customEnd}`;

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {/* Header & Real Data Export Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Executive Financial &amp; Sales Reports
          </h1>
          <p className="text-sm text-muted-foreground">
            Interactive period analytics, FIFO profitability &amp; structured financial exports
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap no-print">
          <Button
            onClick={fetchReportData}
            variant="ghost"
            size="icon"
            disabled={loading}
            aria-label="Refresh analytics"
            title="Refresh report data"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </Button>
          <Button
            onClick={handleExportCsv}
            variant="outline"
            size="md"
            disabled={loading}
            leftIcon={<Download className="w-4 h-4" />}
          >
            Export CSV
          </Button>
          <Button
            onClick={handleExportPdf}
            variant="primary"
            size="md"
            disabled={loading}
            isLoading={exportingPdf}
            leftIcon={<FileText className="w-4 h-4" />}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {error && (
        <Card className="p-4 border-destructive/40 bg-destructive/10 text-destructive text-xs font-medium">
          {error}
        </Card>
      )}

      {/* Report Section Tabs */}
      <div className="flex items-center gap-2 border-b border-border pb-2 no-print">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === "overview"
              ? "bg-primary text-primary-foreground shadow-subtle"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Executive Overview
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("collections")}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === "collections"
              ? "bg-primary text-primary-foreground shadow-subtle"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
          }`}
        >
          <Landmark className="w-3.5 h-3.5" />
          Weekly Collections &amp; Bank Deposits
        </button>
      </div>

      {activeTab === "collections" ? (
        <WeeklyCollectionsSection />
      ) : (
        <>
          {/* Date Range + Batch Scope Selector Bar */}
          <Card className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
            <DateRangeBar
              value={dateRange}
              onChange={setDateRange}
              startDate={customStart}
              endDate={customEnd}
              onCustomDateChange={(start: string, end: string) => {
                setCustomStart(start);
                setCustomEnd(end);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-secondary/70 border border-border px-3 py-1.5">
                <Layers className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="text-[11px] font-medium text-muted-foreground">Scope:</span>
                <select
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                  aria-label="Filter analytics by batch"
                  className="bg-transparent text-xs font-semibold text-foreground focus:outline-none cursor-pointer pr-1"
                >
                  <option value="ALL">All Batches (Company-Wide)</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.reference} ({b.status})
                    </option>
                  ))}
                </select>
              </div>
              {selectedBatchId !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setSelectedBatchId("ALL")}
                  className="h-8 px-3 rounded-full border border-border bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  Reset Scope
                </button>
              )}
              <span className="text-xs text-muted-foreground font-medium px-1 whitespace-nowrap">
                {windowRange.label}
              </span>
            </div>
          </Card>

          {/* Period Executive Financial Ledger Bento */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="animate-fade-up" style={{ animationDelay: "0ms" }}>
              <MetricCard
                variant="hero"
                label="Turnover (Revenue)"
                value={formatCurrency(totalRevenue)}
                trend={calcTrend(totalRevenue, prevRevenue)}
                description={`${validSalesCount} completed orders · Avg ${formatCurrency(avgOrderValue)}`}
                icon={DollarSign}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "90ms" }}>
              <MetricCard
                variant="emerald"
                label="Gross Profit"
                value={formatCurrency(totalGrossProfit)}
                trend={calcTrend(totalGrossProfit, prevGrossProfit)}
                description={`${profitMarginPercent}% gross margin`}
                icon={TrendingUp}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "180ms" }}>
              <MetricCard
                variant="rose"
                label="Operating Expenses"
                value={formatCurrency(totalExpensesAmt)}
                trend={calcTrend(totalExpensesAmt, prevExpensesAmt)}
                description={`${filteredExpenses.length} expense vouchers`}
                icon={Receipt}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "270ms" }}>
              <MetricCard
                label="Net Realized Profit"
                value={formatCurrency(netRealizedProfit)}
                trend={calcTrend(netRealizedProfit, prevNetProfit)}
                description="Gross profit minus overhead"
                icon={PiggyBank}
              />
            </div>
          </div>

          {/* Interactive Animated Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Animated Revenue vs Gross Profit Trend */}
            <Card className="lg:col-span-7 p-5 space-y-4 animate-fade-up" style={{ animationDelay: "180ms" }}>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Turnover vs. Gross Profit Trend
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {windowRange.label}
                  </p>
                </div>

                {/* Area | Bars Switcher */}
                <div className="inline-flex items-center p-1 rounded-full bg-secondary border border-border">
                  <button
                    type="button"
                    onClick={() => setChartMode("area")}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition-colors",
                      chartMode === "area"
                        ? "bg-card text-foreground shadow-subtle"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <LineChart className="w-3.5 h-3.5" />
                    <span>Area</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("bars")}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition-colors",
                      chartMode === "bars"
                        ? "bg-card text-foreground shadow-subtle"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Bars</span>
                  </button>
                </div>
              </div>

              <AnimatedTrendChart
                data={trendSeries}
                mode={chartMode}
                height={235}
                animKey={`${animKey}-${chartMode}`}
              />
            </Card>

            {/* Right: Interactive Animated Pie / Donut Breakdown */}
            <Card className="lg:col-span-5 p-5 space-y-4 animate-fade-up" style={{ animationDelay: "280ms" }}>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <PieChart className="w-4 h-4 text-muted-foreground" />
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Distribution Mix
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Hover slice to inspect share
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center p-0.5 rounded-full bg-secondary border border-border">
                  {(
                    [
                      { id: "payment", label: "Payments" },
                      { id: "category", label: "Categories" },
                      { id: "expenses", label: "Expenses" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDonutTab(t.id)}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors",
                        donutTab === t.id
                          ? "bg-card text-foreground shadow-subtle"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <AnimatedDonutChart
                slices={activeDonutData.slices}
                centerLabel={activeDonutData.centerLabel}
                emptyMessage={activeDonutData.emptyMessage}
                size={180}
                animKey={`${animKey}-${donutTab}`}
              />
            </Card>
          </div>

          {/* Profitability Waterfall + Top Selling Fragrances Leaderboard */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Profitability Waterfall */}
            <Card className="lg:col-span-5 p-5 space-y-4 animate-fade-up" style={{ animationDelay: "340ms" }}>
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Margin &amp; Cost Waterfall
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Turnover to net profit conversion
                  </p>
                </div>
                <Badge variant="outline">{profitMarginPercent}% Gross Margin</Badge>
              </div>

              <ProfitabilityWaterfall
                revenue={totalRevenue}
                cogs={totalCogs}
                grossProfit={totalGrossProfit}
                expenses={totalExpensesAmt}
                netProfit={netRealizedProfit}
                animKey={animKey}
              />
            </Card>

            {/* Top-Selling Fragrances Leaderboard (Paginated) */}
            <Card className="lg:col-span-7 p-5 space-y-4 animate-fade-up" style={{ animationDelay: "420ms" }}>
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Top-Selling Fragrances
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Ranked by period revenue &amp; FIFO profit contribution
                  </p>
                </div>
                <Badge variant="outline">{topProducts.length} SKUs sold</Badge>
              </div>

              {topProducts.length === 0 ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  No product sales recorded for {windowRange.label}.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-border text-left text-muted-foreground">
                          <th className="py-2 pr-3 font-medium">Product</th>
                          <th className="py-2 px-2 text-right font-medium">Units</th>
                          <th className="py-2 px-2 text-right font-medium">Revenue</th>
                          <th className="py-2 px-2 text-right font-medium hidden sm:table-cell">Profit</th>
                          <th className="py-2 pl-2 text-right font-medium">Margin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {topProductsPg.paginatedItems.map((item, idx) => {
                          const rank = (topProductsPg.page - 1) * topProductsPg.pageSize + idx + 1;
                          const revShare =
                            totalRevenue > 0
                              ? Math.min(100, Math.round((item.revenue / totalRevenue) * 100))
                              : 0;

                          return (
                            <tr key={`${item.name}-${rank}`} className="hover:bg-secondary/35 transition-colors">
                              <td className="py-2.5 pr-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="text-[11px] font-mono text-muted-foreground w-5 shrink-0 tabular-nums">
                                    #{String(rank).padStart(2, "0")}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-foreground truncate max-w-[190px] sm:max-w-[240px]">
                                      {item.name}
                                    </div>
                                    <div className="w-24 h-1 rounded-full bg-secondary overflow-hidden mt-1">
                                      <div
                                        key={`${animKey}-rev-${rank}`}
                                        className="h-full rounded-full bg-foreground animate-bar-grow-x"
                                        style={{
                                          width: `${Math.max(4, revShare)}%`,
                                          animationDelay: `${120 + idx * 60}ms`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums font-medium text-foreground">
                                {item.unitsSold}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-foreground">
                                {formatCurrency(item.revenue)}
                              </td>
                              <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-emerald-500 hidden sm:table-cell">
                                {formatCurrency(item.profit)}
                              </td>
                              <td className="py-2.5 pl-2 text-right tabular-nums">
                                <span className="inline-block px-2 py-0.5 rounded-full bg-secondary border border-border/70 text-[11px] font-semibold text-foreground">
                                  {item.marginPercent}%
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={topProductsPg.page}
                    pageSize={topProductsPg.pageSize}
                    totalItems={topProductsPg.totalItems}
                    onPageChange={topProductsPg.setPage}
                    pageSizeOptions={[8, 16, 30]}
                    itemLabel="products"
                    className="pt-3 mt-2"
                  />
                </>
              )}
            </Card>
          </div>

          {/* Batch-by-Batch Performance Comparison (Visible in All Batches Scope) */}
          {selectedBatchId === "ALL" && batchComparison.length > 0 && (
            <Card className="p-5 space-y-4 animate-fade-up" style={{ animationDelay: "460ms" }}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Batch-by-Batch Performance Comparison
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    FIFO revenue, gross profit, linked expenses &amp; sell-through across batches for {windowRange.label}
                  </p>
                </div>
                <Badge variant="outline">{batchComparison.length} Batches</Badge>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Batch Reference</th>
                      <th className="py-2 px-2 font-medium">Sell-Through</th>
                      <th className="py-2 px-2 text-right font-medium hidden md:table-cell">Investment</th>
                      <th className="py-2 px-2 text-right font-medium">Revenue</th>
                      <th className="py-2 px-2 text-right font-medium hidden sm:table-cell">Gross Profit</th>
                      <th className="py-2 px-2 text-right font-medium">Net Profit</th>
                      <th className="py-2 pl-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {batchPg.paginatedItems.map((b) => (
                      <tr key={b.id} className="hover:bg-secondary/35 transition-colors">
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">{b.reference}</span>
                            <Badge variant={b.status === "COMPLETED" ? "outline" : "secondary"}>
                              {b.status}
                            </Badge>
                          </div>
                          {b.supplierName && (
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {b.supplierName}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="w-28 space-y-1">
                            <div className="flex justify-between text-[11px] tabular-nums">
                              <span className="font-semibold text-foreground">{b.sellThroughPct}%</span>
                              <span className="text-muted-foreground">{b.soldUnits}/{b.purchasedUnits}</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                              <div
                                key={`${animKey}-sell-${b.id}`}
                                className="h-full rounded-full bg-foreground animate-bar-grow-x"
                                style={{
                                  width: `${b.sellThroughPct}%`,
                                  animationDelay: "180ms",
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-muted-foreground hidden md:table-cell">
                          {formatCurrency(b.totalInvestment)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-foreground">
                          {formatCurrency(b.revenue)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-medium text-emerald-500 hidden sm:table-cell">
                          {formatCurrency(b.profit)} ({b.marginPercent}%)
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-foreground">
                          {formatCurrency(b.netProfit)}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedBatchId(b.id);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                          >
                            Inspect
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pagination
                page={batchPg.page}
                pageSize={batchPg.pageSize}
                totalItems={batchPg.totalItems}
                onPageChange={batchPg.setPage}
                pageSizeOptions={[6, 12, 24]}
                itemLabel="batches"
                className="pt-3 mt-2"
              />
            </Card>
          )}

          {/* Inventory Health & Asset Valuation */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {selectedBatch
                    ? `Batch Valuation & Remaining Stock — ${selectedBatch.reference}`
                    : "Asset Valuation & Stock Health"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {totalStockUnits} bottles remaining across {scopedStockLines.length} lines
                  {selectedBatch ? ` · Total Batch Investment: ${formatCurrency(selectedBatch.totalInvestment)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>Healthy: {stockHealth.healthy}</span>
                <span>·</span>
                <span className="text-warning font-medium">Low: {stockHealth.lowStock}</span>
                <span>·</span>
                <span className="text-destructive font-medium">Out: {stockHealth.outOfStock}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border rounded-2xl border border-border bg-secondary/30">
              <div className="p-4">
                <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Total Physical Units
                </div>
                <div className="text-lg font-semibold text-foreground mt-1 tabular-nums">
                  {totalStockUnits} bottles
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  FIFO Cost Valuation
                </div>
                <div className="text-lg font-semibold text-foreground mt-1">
                  <Money amount={totalStockCostValuation} />
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Potential Retail Value
                </div>
                <div className="text-lg font-semibold text-foreground mt-1">
                  <Money amount={totalStockPotentialRetail} />
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Unrealized Margin
                </div>
                <div className="text-lg font-semibold text-emerald-500 mt-1 tabular-nums">
                  {formatCurrency(unrealizedMarginPotential)}
                </div>
              </div>
            </div>

            {/* Stacked Animated Stock Health Progress Bar */}
            {scopedStockLines.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Catalog Stock Health Ratio</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {stockHealth.healthyPct}% Healthy
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-secondary overflow-hidden flex">
                  <div
                    key={`${animKey}-h`}
                    className="h-full bg-emerald-500 animate-bar-grow-x"
                    style={{ width: `${stockHealth.healthyPct}%`, animationDelay: "120ms" }}
                  />
                  <div
                    key={`${animKey}-l`}
                    className="h-full bg-warning animate-bar-grow-x"
                    style={{ width: `${stockHealth.lowPct}%`, animationDelay: "220ms" }}
                  />
                  <div
                    key={`${animKey}-o`}
                    className="h-full bg-destructive animate-bar-grow-x"
                    style={{ width: `${stockHealth.outPct}%`, animationDelay: "320ms" }}
                  />
                </div>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
