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
  CheckCircle2,
  AlertTriangle,
  Wallet,
} from "lucide-react";
import { WeeklyCollectionsSection } from "@/components/reports/WeeklyCollectionsSection";
import {
  allocateAmountAcrossGroupsPesewas,
  computeFinancialSummary,
  deriveSaleFinancials,
  fromPesewas,
  isDemoOrEmptyBatch,
  toPesewas,
  type FinancialBatchInput,
  type FinancialSaleInput,
} from "@/lib/calculations/reporting-engine";

interface SaleItem {
  id: string;
  productId?: string | null;
  quantity: number;
  unitPrice: number;
  revenue: number;
  cost: number;
  profit: number;
  batchId?: string | null;
  batch?: { id: string; reference: string } | null;
  product: { id?: string; name: string; sku: string | null; category?: string | null };
}

interface SaleRefundItem {
  saleItemId: string;
  quantity: number;
  refundAmount: number;
  returnCondition: string;
  restockedQuantity: number;
  reversedCogs: number;
}

interface SaleRefund {
  id: string;
  refundAmount: number;
  cashRefunded: number;
  creditApplied: number;
  returnedCogs: number;
  items?: SaleRefundItem[];
}

interface SalePayment {
  amount: number;
  isVoided?: boolean;
  paymentMethod?: string;
}

interface Sale {
  id: string;
  saleDate: string;
  subtotal?: number;
  discount?: number;
  totalAmount: number;
  totalCost?: number;
  grossProfit: number;
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus?: string;
  paymentMethod: string;
  status: string;
  saleItems: SaleItem[];
  salePayments?: SalePayment[];
  refunds?: SaleRefund[];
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

function scopeSalesToBatchInputs(
  salesList: Sale[],
  batchId: string,
  productLookup: { byId: Map<string, Product>; byName: Map<string, Product> }
): Array<{ sale: Sale; input: FinancialSaleInput }> {
  const toInput = (s: Sale): FinancialSaleInput => ({
    id: s.id,
    status: s.status,
    paymentStatus: s.paymentStatus,
    paymentMethod: s.paymentMethod,
    subtotal: s.subtotal,
    discount: s.discount,
    totalAmount: s.totalAmount,
    totalCost: s.totalCost,
    grossProfit: s.grossProfit,
    amountPaid: s.amountPaid,
    balanceDue: s.balanceDue,
    salePayments: s.salePayments,
    refunds: s.refunds,
    saleItems: (s.saleItems || []).map((it) => {
      const match =
        (it.product?.id ? productLookup.byId.get(it.product.id) : undefined) ??
        (it.product?.name ? productLookup.byName.get(it.product.name.toLowerCase()) : undefined);
      return {
        ...it,
        category: it.product?.category || match?.category || "Uncategorized",
      };
    }),
  });

  if (batchId === "ALL") {
    return salesList.map((s) => ({ sale: s, input: toInput(s) }));
  }

  const scoped: Array<{ sale: Sale; input: FinancialSaleInput }> = [];
  for (const s of salesList) {
    const baseInput = toInput(s);
    const derived = deriveSaleFinancials(baseInput);
    const matchingLines = derived.lines.filter((l) => l.batchId === batchId);
    if (matchingLines.length === 0) continue;

    if (matchingLines.length === derived.lines.length) {
      scoped.push({ sale: s, input: baseInput });
      continue;
    }

    const matchingItemIds = new Set(matchingLines.map((l) => l.saleItemId));
    const matchingGrossP = matchingLines.reduce((acc, l) => acc + l.grossRevenuePesewas, 0);
    const matchingDiscP = matchingLines.reduce((acc, l) => acc + l.allocatedDiscountPesewas, 0);
    const matchingAdjRevP = matchingLines.reduce((acc, l) => acc + l.adjustedRevenuePesewas, 0);
    const matchingCogsP = matchingLines.reduce((acc, l) => acc + l.grossCogsPesewas, 0);

    // Deterministic integer-pesewa proration across batch slices of a mixed-batch order (zero rounding drift)
    const batchWeightMap = new Map<string, number>();
    for (const line of derived.lines) {
      const bKey = line.batchId || "UNASSIGNED";
      batchWeightMap.set(bKey, (batchWeightMap.get(bKey) || 0) + line.adjustedRevenuePesewas);
    }
    const batchGroups = Array.from(batchWeightMap.entries()).map(([id, weightPesewas]) => ({
      id,
      weightPesewas,
    }));
    const allocPesewasForBatch = (totalPesewas: number): number =>
      allocateAmountAcrossGroupsPesewas(totalPesewas, batchGroups).get(batchId) || 0;

    const scopedRefunds = (s.refunds || [])
      .map((r) => {
        const items = (r.items || []).filter((ri) => matchingItemIds.has(ri.saleItemId));
        if (items.length === 0) return null;
        const rAmtP = items.reduce((a, ri) => a + toPesewas(ri.refundAmount), 0);
        const rCogsP = items.reduce((a, ri) => a + toPesewas(ri.reversedCogs), 0);

        const refundItemGroups = new Map<string, number>();
        for (const rLine of r.items || []) {
          const origLine = derived.lines.find((dl) => dl.saleItemId === rLine.saleItemId);
          const bKey = origLine?.batchId || "UNASSIGNED";
          refundItemGroups.set(bKey, (refundItemGroups.get(bKey) || 0) + toPesewas(rLine.refundAmount));
        }
        const rGroups = Array.from(refundItemGroups.entries()).map(([id, weightPesewas]) => ({
          id,
          weightPesewas,
        }));
        const scopedCashRefP =
          allocateAmountAcrossGroupsPesewas(toPesewas(r.cashRefunded), rGroups).get(batchId) || 0;
        const scopedCredAppP =
          allocateAmountAcrossGroupsPesewas(toPesewas(r.creditApplied), rGroups).get(batchId) || 0;

        return {
          ...r,
          refundAmount: fromPesewas(rAmtP),
          returnedCogs: fromPesewas(rCogsP),
          cashRefunded: fromPesewas(scopedCashRefP),
          creditApplied: fromPesewas(scopedCredAppP),
          items,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    scoped.push({
      sale: s,
      input: {
        ...baseInput,
        subtotal: fromPesewas(matchingGrossP),
        discount: fromPesewas(matchingDiscP),
        totalAmount: fromPesewas(matchingAdjRevP),
        totalCost: fromPesewas(matchingCogsP),
        grossProfit: fromPesewas(matchingAdjRevP - matchingCogsP),
        amountPaid:
          s.amountPaid !== undefined
            ? fromPesewas(allocPesewasForBatch(toPesewas(s.amountPaid)))
            : undefined,
        balanceDue:
          s.balanceDue !== undefined
            ? fromPesewas(allocPesewasForBatch(toPesewas(s.balanceDue)))
            : undefined,
        salePayments: s.salePayments?.map((p) => ({
          ...p,
          amount: fromPesewas(allocPesewasForBatch(toPesewas(p.amount))),
        })),
        refunds: scopedRefunds,
        saleItems: (baseInput.saleItems || []).filter((it) => matchingItemIds.has(it.id)),
      },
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
  const [showDemoBatches, setShowDemoBatches] = useState(false);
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

  // Un-scoped current-window sales & expenses (including VOIDED so engine tracks voided count cleanly)
  const windowSalesAll = useMemo(
    () =>
      sales.filter((s) => {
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

  // Scoped sales & expenses (with full-order proportional discount & refund attribution)
  const scopedSalesEntries = useMemo(
    () => scopeSalesToBatchInputs(windowSalesAll, selectedBatchId, productLookup),
    [windowSalesAll, selectedBatchId, productLookup]
  );

  const prevScopedSalesEntries = useMemo(() => {
    const windowPrev = sales.filter((s) => {
      const d = new Date(s.saleDate);
      return d >= windowRange.prevStart && d <= windowRange.prevEnd;
    });
    return scopeSalesToBatchInputs(windowPrev, selectedBatchId, productLookup);
  }, [sales, windowRange, selectedBatchId, productLookup]);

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

  const financialBatches = useMemo<FinancialBatchInput[]>(
    () =>
      batches.map((b) => {
        const items = b.batchItems || [];
        return {
          id: b.id,
          reference: b.reference,
          status: b.status,
          supplierName: b.supplier?.name || null,
          totalInvestment: Number(b.totalInvestment || 0),
          purchasedUnits: items.reduce((s, bi) => s + Number(bi.quantityPurchased || 0), 0),
          remainingUnits: items.reduce((s, bi) => s + Number(bi.quantityRemaining || 0), 0),
        };
      }),
    [batches]
  );

  const windowAllInputs = useMemo(
    () => scopeSalesToBatchInputs(windowSalesAll, "ALL", productLookup),
    [windowSalesAll, productLookup]
  );

  const windowAllSummary = useMemo(
    () =>
      computeFinancialSummary({
        sales: windowAllInputs.map((e) => e.input),
        expenses: windowExpensesAll.map((e) => ({
          id: e.id,
          amount: e.amount,
          batchId: e.batchId || e.batch?.id || null,
        })),
        batches: financialBatches,
      }),
    [windowAllInputs, windowExpensesAll, financialBatches]
  );

  const activeSummary = useMemo(() => {
    if (selectedBatchId === "ALL") return windowAllSummary;
    return computeFinancialSummary({
      sales: scopedSalesEntries.map((e) => e.input),
      expenses: filteredExpenses.map((e) => ({
        id: e.id,
        amount: e.amount,
        batchId: e.batchId || e.batch?.id || null,
      })),
      batches: financialBatches.filter((b) => b.id === selectedBatchId),
    });
  }, [selectedBatchId, windowAllSummary, scopedSalesEntries, filteredExpenses, financialBatches]);

  const prevSummary = useMemo(
    () =>
      computeFinancialSummary({
        sales: prevScopedSalesEntries.map((e) => e.input),
        expenses: prevExpenses.map((e) => ({
          id: e.id,
          amount: e.amount,
          batchId: e.batchId || e.batch?.id || null,
        })),
      }),
    [prevScopedSalesEntries, prevExpenses]
  );

  // Date lookup map for active derived sales
  const derivedSalesWithDates = useMemo(() => {
    const dateById = new Map<string, string>();
    scopedSalesEntries.forEach(({ sale }) => dateById.set(sale.id, sale.saleDate));
    return activeSummary.derivedSales
      .filter((d) => d.status !== "VOIDED")
      .map((d) => ({ derived: d, saleDate: dateById.get(d.saleId) || "" }));
  }, [activeSummary.derivedSales, scopedSalesEntries]);

  // Executive KPIs (from central integer-pesewa reporting engine)
  const grossSales = activeSummary.grossSales;
  const totalDiscounts = activeSummary.totalDiscounts;
  const totalRefunds = activeSummary.totalRefunds;
  const totalRevenue = activeSummary.netSales;
  const totalGrossProfit = activeSummary.grossProfit;
  const totalCogs = activeSummary.netCogs;
  const totalExpensesAmt = activeSummary.operatingExpenses;
  const netRealizedProfit = activeSummary.netProfit;

  const validSalesCount = activeSummary.orderCounts.activeTotal;
  const avgOrderValue = activeSummary.avgOrderValue;
  const profitMarginPercent = Math.round(activeSummary.grossMarginPercent);

  const prevRevenue = prevSummary.netSales;
  const prevGrossProfit = prevSummary.grossProfit;
  const prevExpensesAmt = prevSummary.operatingExpenses;
  const prevNetProfit = prevSummary.netProfit;

  // Dynamic Chart Buckets matching selected Date Range (using discount- & refund-adjusted net sales & profit)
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
      derivedSalesWithDates.forEach(({ derived, saleDate }) => {
        const h = new Date(saleDate).getHours();
        const b = Math.min(5, Math.floor(h / 4));
        buckets[b].revenue += fromPesewas(derived.netSalesPesewas);
        buckets[b].profit += fromPesewas(derived.grossProfitPesewas);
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
      derivedSalesWithDates.forEach(({ derived, saleDate }) => {
        const m = new Date(saleDate).getMonth();
        buckets[m].revenue += fromPesewas(derived.netSalesPesewas);
        buckets[m].profit += fromPesewas(derived.grossProfitPesewas);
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
      derivedSalesWithDates.forEach(({ derived, saleDate }) => {
        const diffDays = Math.floor(
          (new Date(saleDate).getTime() - windowRange.start.getTime()) / 86400000
        );
        const idx = Math.min(weeks - 1, Math.max(0, Math.floor(diffDays / 7)));
        buckets[idx].revenue += fromPesewas(derived.netSalesPesewas);
        buckets[idx].profit += fromPesewas(derived.grossProfitPesewas);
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

    derivedSalesWithDates.forEach(({ derived, saleDate }) => {
      const d = new Date(saleDate);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const idx = lookup.get(key);
      if (idx !== undefined) {
        buckets[idx].revenue += fromPesewas(derived.netSalesPesewas);
        buckets[idx].profit += fromPesewas(derived.grossProfitPesewas);
        buckets[idx].orders += 1;
      }
    });

    return buckets;
  }, [dateRange, windowRange, derivedSalesWithDates]);

  // Payment Method Breakdown (strictly from actual recorded payment transactions)
  const paymentBreakdown = useMemo(
    () =>
      activeSummary.paymentMethodBreakdown.map((pm) => ({
        method: pm.method,
        count: pm.transactionCount,
        orderCount: pm.orderCount,
        amount: pm.amount,
        sharePercent: Math.round(pm.sharePercent),
      })),
    [activeSummary.paymentMethodBreakdown]
  );

  // Category Share Breakdown (discount- & refund-adjusted net revenue)
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, { count: number; amountPesewas: number }> = {};
    derivedSalesWithDates.forEach(({ derived }) => {
      derived.lines.forEach((line) => {
        const category = line.category || "Uncategorized";
        if (!map[category]) map[category] = { count: 0, amountPesewas: 0 };
        map[category].count += line.netQuantity;
        map[category].amountPesewas += line.netRevenuePesewas;
      });
    });
    return Object.entries(map)
      .sort((a, b) => b[1].amountPesewas - a[1].amountPesewas)
      .map(([category, v]) => ({
        category,
        count: v.count,
        amount: fromPesewas(v.amountPesewas),
      }));
  }, [derivedSalesWithDates]);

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

  // Top-Selling Products Leaderboard (Discount- & Refund-Adjusted)
  const topProducts = useMemo(
    () =>
      activeSummary.products.map((p) => ({
        name: p.name,
        sku: p.sku || "-",
        unitsSold: p.netUnitsSold,
        revenue: p.netRevenue,
        cost: p.netCogs,
        profit: p.netProfit,
        marginPercent: Math.round(p.marginPercent),
      })),
    [activeSummary.products]
  );

  // Unconditional pagination hooks
  const topProductsPg = usePagination(topProducts, 8);

  // Batch-by-Batch Performance Comparison (excludes empty/demo batches unless requested)
  const allBatchComparison = useMemo(
    () =>
      windowAllSummary.batches.map((b) => ({
        id: b.id,
        reference: b.reference,
        status: b.status,
        supplierName: b.supplierName,
        purchasedUnits: b.purchasedUnits,
        remainingUnits: b.remainingUnits,
        soldUnits: b.unitsSold,
        sellThroughPct: b.sellThroughPct,
        totalInvestment: b.totalInvestment,
        grossSales: b.grossSales,
        discounts: b.discounts,
        refunds: b.refunds,
        revenue: b.netSales,
        profit: b.grossProfit,
        marginPercent: Math.round(b.marginPercent),
        linkedExpenses: b.linkedExpenses,
        netProfit: b.netProfit,
        isDemoOrEmpty: isDemoOrEmptyBatch({
          reference: b.reference,
          purchasedUnits: b.purchasedUnits,
          totalInvestmentPesewas: b.totalInvestmentPesewas,
          netSalesPesewas: b.netSalesPesewas,
        }),
      })),
    [windowAllSummary.batches]
  );

  const demoBatchesHiddenCount = useMemo(
    () => allBatchComparison.filter((b) => b.isDemoOrEmpty).length,
    [allBatchComparison]
  );

  const batchComparison = useMemo(
    () =>
      showDemoBatches
        ? allBatchComparison
        : allBatchComparison.filter((b) => !b.isDemoOrEmpty),
    [allBatchComparison, showDemoBatches]
  );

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
          name: bi.product?.name || "Product",
          category: match?.category || "Uncategorized",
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
        category: p.category || "Uncategorized",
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
      grossSales,
      totalDiscounts,
      totalRefunds,
      totalCogs,
      totalGrossProfit,
      grossMarginPercent: profitMarginPercent,
      totalExpenses: totalExpensesAmt,
      netProfit: netRealizedProfit,
      validSalesCount,
      avgOrderValue,
      cashCollected: activeSummary.cashCollected,
      legacyUnrecordedUpfront: activeSummary.legacyUnrecordedUpfront,
      cashRefunded: activeSummary.cashRefunded,
      netCashCollected: activeSummary.netCashCollected,
      outstandingBalances: activeSummary.outstandingBalances,
      orderCounts: activeSummary.orderCounts,
      reconciliationStatus: {
        allPassed: activeSummary.reconciliation.allPassed,
        discrepancies: activeSummary.reconciliation.discrepancies,
      },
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
              {activeSummary.reconciliation.allPassed ? (
                <span
                  title="Company = Products = Batches reconciled in integer pesewas"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Reconciled
                </span>
              ) : (
                <span
                  title={activeSummary.reconciliation.discrepancies.join("; ")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-semibold whitespace-nowrap"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Variance ({activeSummary.reconciliation.discrepancies.length})
                </span>
              )}
            </div>
          </Card>

          {activeSummary.costCoverage.hasUnverifiedZeroCost && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-semibold">
                  Cost Coverage Warning ({activeSummary.costCoverage.verifiedCostCoveragePercent}% verified)
                </p>
                <p className="mt-0.5 text-amber-700/90 dark:text-amber-300/90">
                  {activeSummary.costCoverage.unverifiedZeroCostSalesCount} sale(s) totaling{" "}
                  {formatCurrency(activeSummary.costCoverage.unverifiedZeroCostRevenue)} use unverified GH₵0 landed cost. Gross profit on those sales may be overstated; add confirmed landed batch costs before relying on margin figures.
                </p>
              </div>
            </div>
          )}

          {/* Period Executive Financial Ledger Bento */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="animate-fade-up" style={{ animationDelay: "0ms" }}>
              <MetricCard
                variant="hero"
                label="Net Sales Revenue"
                value={formatCurrency(totalRevenue)}
                trend={calcTrend(totalRevenue, prevRevenue)}
                description={`Gross ${formatCurrency(grossSales)} · Disc -${formatCurrency(totalDiscounts)}${totalRefunds > 0 ? ` · Ref -${formatCurrency(totalRefunds)}` : ""}`}
                icon={DollarSign}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "90ms" }}>
              <MetricCard
                variant="emerald"
                label="Gross Profit"
                value={formatCurrency(totalGrossProfit)}
                trend={calcTrend(totalGrossProfit, prevGrossProfit)}
                description={`${profitMarginPercent}% gross margin · Net COGS ${formatCurrency(totalCogs)}`}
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

          {/* Cash Collection, Receivables & Order Lifecycle Strip (Separate Cash vs Sales Dimension) */}
          <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground">Actual Cash Collected</div>
                <div className="text-base font-bold tabular-nums text-foreground">
                  {formatCurrency(activeSummary.cashCollected)}
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {activeSummary.cashRefunded > 0
                    ? `Net ${formatCurrency(activeSummary.netCashCollected)} after ${formatCurrency(activeSummary.cashRefunded)} ref`
                    : activeSummary.legacyUnrecordedUpfront > 0
                    ? `Recorded txns · +${formatCurrency(activeSummary.legacyUnrecordedUpfront)} legacy upfront`
                    : "Verified payment transactions"}
                </div>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-muted-foreground">Outstanding Customer Balances</div>
              <div className="text-base font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatCurrency(activeSummary.outstandingBalances)}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Partial ({activeSummary.orderCounts.partial}) &amp; Unpaid ({activeSummary.orderCounts.unpaid})
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-muted-foreground">Discounts &amp; Refunds</div>
              <div className="text-sm font-semibold tabular-nums text-foreground">
                -{formatCurrency(totalDiscounts)} <span className="text-xs font-normal text-muted-foreground">disc</span>
                {" · "}
                -{formatCurrency(totalRefunds)} <span className="text-xs font-normal text-muted-foreground">ref</span>
              </div>
              <div className="text-[11px] text-muted-foreground">
                AOV {formatCurrency(avgOrderValue)} across {validSalesCount} active orders
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 lg:justify-end">
              <Badge variant="success">Completed: {activeSummary.orderCounts.completed}</Badge>
              <Badge variant="warning">Partial: {activeSummary.orderCounts.partial}</Badge>
              <Badge variant="outline">Unpaid: {activeSummary.orderCounts.unpaid}</Badge>
              {activeSummary.orderCounts.refunded > 0 && (
                <Badge variant="secondary">Refunded: {activeSummary.orderCounts.refunded}</Badge>
              )}
              {activeSummary.orderCounts.voided > 0 && (
                <Badge variant="destructive">Voided: {activeSummary.orderCounts.voided} excl.</Badge>
              )}
            </div>
          </Card>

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
                    Discount- &amp; refund-adjusted net revenue &amp; FIFO profit contribution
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
          {selectedBatchId === "ALL" && (batchComparison.length > 0 || demoBatchesHiddenCount > 0) && (
            <Card className="p-5 space-y-4 animate-fade-up" style={{ animationDelay: "460ms" }}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Batch-by-Batch Performance Comparison
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Discount- &amp; refund-adjusted FIFO revenue, gross profit, linked expenses &amp; sell-through for {windowRange.label}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {demoBatchesHiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDemoBatches((v) => !v)}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground underline underline-offset-2"
                    >
                      {showDemoBatches
                        ? "Hide empty/demo"
                        : `Show ${demoBatchesHiddenCount} empty/demo`}
                    </button>
                  )}
                  <Badge variant="outline">{batchComparison.length} Batches</Badge>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Batch Reference</th>
                      <th className="py-2 px-2 font-medium">Sell-Through</th>
                      <th className="py-2 px-2 text-right font-medium hidden md:table-cell">Investment</th>
                      <th className="py-2 px-2 text-right font-medium hidden xl:table-cell">Gross Sales</th>
                      <th className="py-2 px-2 text-right font-medium hidden lg:table-cell">Discounts</th>
                      <th className="py-2 px-2 text-right font-medium">Net Sales</th>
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
                        <td className="py-2.5 px-2 text-right tabular-nums text-muted-foreground hidden xl:table-cell">
                          {formatCurrency(b.grossSales)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-rose-500 hidden lg:table-cell">
                          {b.discounts > 0 ? `-${formatCurrency(b.discounts)}` : formatCurrency(0)}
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
                  {totalStockUnits} units remaining across {scopedStockLines.length} lines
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
                  {totalStockUnits} units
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
