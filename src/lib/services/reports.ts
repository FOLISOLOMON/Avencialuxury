import { prisma } from "@/lib/db/prisma";
import { PaymentMethod, Prisma } from "@prisma/client";
import { getBusinessDayBounds } from "@/lib/utils";
import {
  computeFinancialSummary,
  fromPesewas,
  deriveSaleFinancials,
  isDebtPaymentRecordReversed,
  mergeRecordedSalePayments,
  type BatchInventoryMovements,
  type FinancialBatchInput,
} from "@/lib/calculations/reporting-engine";

export interface ReportFilter {
  quickRange?: string;
  startDate?: Date | string;
  endDate?: Date | string;
  customerId?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  batchId?: string;
  productId?: string;
  creatorId?: string;
  search?: string;
}

function roundCurrency(val: number): number {
  return Math.round(val * 100) / 100;
}

function calculatePercentage(part: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((part / total) * 10000) / 100;
}

// ----------------------------------------------------------------------
// 1. SALES REPORT SERVICE (Authoritative Single Source of Truth)
// ----------------------------------------------------------------------
export async function getSalesReport(businessId: string, filter?: ReportFilter) {
  const { startDate, endDate } = getBusinessDayBounds(
    filter?.quickRange,
    filter?.startDate,
    filter?.endDate
  );

  const dateCondition: Prisma.DateTimeFilter = {};
  if (startDate) dateCondition.gte = startDate;
  if (endDate) dateCondition.lte = endDate;

  const saleWhere: Prisma.SaleWhereInput = {
    businessId,
    ...(startDate || endDate ? { saleDate: dateCondition } : {}),
  };

  if (filter?.creatorId) {
    saleWhere.creatorId = filter.creatorId;
  }

  if (filter?.customerId) {
    saleWhere.customerId = filter.customerId;
  }

  if (filter?.paymentMethod && filter.paymentMethod !== "ALL") {
    saleWhere.paymentMethod = filter.paymentMethod as PaymentMethod;
  }

  if (filter?.productId || filter?.batchId) {
    saleWhere.saleItems = {
      some: {
        ...(filter.productId ? { productId: filter.productId } : {}),
        ...(filter.batchId ? { batchId: filter.batchId } : {}),
      },
    };
  }

  if (filter?.search && filter.search.trim() !== "") {
    const q = filter.search.trim();
    saleWhere.OR = [
      { id: { contains: q, mode: "insensitive" } },
      { notes: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  const pStatus = filter?.paymentStatus?.toUpperCase();
  if (pStatus && pStatus !== "ALL") {
    if (pStatus === "VOIDED") {
      saleWhere.status = "VOIDED";
    } else if (pStatus === "REFUNDED") {
      saleWhere.status = "REFUNDED";
    } else if (pStatus === "PAID" || pStatus === "PARTIAL" || pStatus === "UNPAID") {
      saleWhere.status = { notIn: ["VOIDED", "REFUNDED"] };
      saleWhere.paymentStatus = pStatus as any;
    }
  }

  const salesList = await prisma.sale.findMany({
    where: saleWhere,
    orderBy: { saleDate: "desc" },
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      creator: { select: { id: true, name: true, email: true } },
      lastEditor: { select: { id: true, name: true, email: true } },
      cancellationRequest: {
        include: {
          requester: { select: { id: true, name: true, email: true } },
          reviewer: { select: { id: true, name: true, email: true } },
        },
      },
      saleItems: {
        include: {
          product: { select: { id: true, name: true, sku: true, barcode: true, category: true } },
          batch: { select: { id: true, reference: true } },
        },
      },
      salePayments: {
        where: { isVoided: false },
        select: {
          id: true,
          amount: true,
          paymentMethod: true,
          paymentDate: true,
          paymentRef: true,
          debtPaymentId: true,
          notes: true,
          isVoided: true,
        },
      },
      refunds: {
        orderBy: { refundDate: "desc" },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              batch: { select: { id: true, reference: true } },
            },
          },
        },
      },
    },
  });

  // Operational Expenses for same period (excluding cancelled / reversed)
  const expenseWhere: Prisma.ExpenseWhereInput = {
    businessId,
    status: { notIn: ["CANCELLED", "REVERSED"] },
    ...(startDate || endDate ? { expenseDate: dateCondition } : {}),
  };

  const [expenseRows, rawDebtPayments] = await Promise.all([
    prisma.expense.findMany({
      where: expenseWhere,
      select: {
        id: true,
        amount: true,
        amountPesewas: true,
        batchId: true,
        status: true,
      },
    }),
    prisma.debtPayment.findMany({
      where: { businessId },
      select: {
        id: true,
        saleId: true,
        amount: true,
        paymentMethod: true,
        paymentDate: true,
        notes: true,
        allocationBreakdown: true,
      },
    }),
  ]);

  const activeDebtPayments = rawDebtPayments.filter(
    (dp) => !isDebtPaymentRecordReversed(dp)
  );

  const enrichedSalesList = salesList.map((s) => {
    const mergedPayments = mergeRecordedSalePayments({
      saleId: s.id,
      salePayments: s.salePayments,
      debtPayments: activeDebtPayments,
    });
    return {
      ...s,
      salePayments: mergedPayments.map((rp) => ({
        id: rp.id,
        amount: fromPesewas(rp.amountPesewas),
        paymentMethod: rp.paymentMethod,
        paymentDate: rp.paymentDate,
        isVoided: false,
        source: rp.source,
      })),
    };
  });

  // Central pesewa-exact reporting calculation
  const engineSummary = computeFinancialSummary({
    sales: enrichedSalesList.map((s) => ({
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
      saleItems: s.saleItems,
      refunds: s.refunds,
      salePayments: s.salePayments,
    })),
    expenses: expenseRows,
  });

  const activeSales = enrichedSalesList.filter((s) => s.status !== "VOIDED");
  const totalItemsSold = engineSummary.derivedSales.reduce(
    (sum, ds) => sum + ds.lines.reduce((lSum, line) => lSum + line.netQuantity, 0),
    0
  );

  const derivedBySaleId = new Map(engineSummary.derivedSales.map((d) => [d.saleId, d]));

  // Payment Method Breakdown strictly from actual recorded payment transactions
  const paymentMethodBreakdown = engineSummary.paymentMethodBreakdown.map((pm) => ({
    paymentMethod: pm.method,
    count: pm.transactionCount,
    orderCount: pm.orderCount,
    revenue: pm.amount,
    amount: pm.amount,
    percentage: pm.sharePercent,
  }));

  // Daily Trend
  const salesByDateMap = new Map<string, { revenue: number; cost: number; profit: number; count: number }>();
  activeSales.forEach((s) => {
    const dateKey = s.saleDate.toISOString().split("T")[0];
    const ds = derivedBySaleId.get(s.id);
    const rev = ds ? fromPesewas(ds.netSalesPesewas) : s.totalAmount.toNumber();
    const cogs = ds ? fromPesewas(ds.netCogsPesewas) : s.totalCost.toNumber();
    const prof = ds ? fromPesewas(ds.grossProfitPesewas) : s.grossProfit.toNumber();
    const existing = salesByDateMap.get(dateKey) || { revenue: 0, cost: 0, profit: 0, count: 0 };
    salesByDateMap.set(dateKey, {
      revenue: roundCurrency(existing.revenue + rev),
      cost: roundCurrency(existing.cost + cogs),
      profit: roundCurrency(existing.profit + prof),
      count: existing.count + 1,
    });
  });

  const dailySalesTrend = Array.from(salesByDateMap.entries())
    .map(([date, metrics]) => ({ date, ...metrics }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    sales: enrichedSalesList,
    summary: {
      totalTransactions: engineSummary.orderCounts.activeTotal,
      totalItemsSold,
      grossSales: engineSummary.grossSales,
      totalDiscounts: engineSummary.totalDiscounts,
      totalRefunds: engineSummary.totalRefunds,
      totalSalesRevenue: engineSummary.netSales,
      totalAmountCollected: engineSummary.cashCollected,
      legacyUnrecordedUpfront: engineSummary.legacyUnrecordedUpfront,
      cashRefunded: engineSummary.cashRefunded,
      netCashCollected: engineSummary.netCashCollected,
      totalOutstanding: engineSummary.outstandingBalances,
      totalCostOfGoods: engineSummary.netCogs,
      totalGrossProfit: engineSummary.grossProfit,
      totalExpenses: engineSummary.operatingExpenses,
      netProfit: engineSummary.netProfit,
      averageOrderValue: engineSummary.avgOrderValue,
      profitMargin: engineSummary.grossMarginPercent,
      completedCount: engineSummary.orderCounts.completed,
      partialCount: engineSummary.orderCounts.partial,
      unpaidCount: engineSummary.orderCounts.unpaid,
      voidedSalesCount: engineSummary.orderCounts.voided,
      refundedSalesCount: engineSummary.orderCounts.refunded,
      costCoverage: engineSummary.costCoverage,
      reconciliation: engineSummary.reconciliation,
    },
    paymentMethodBreakdown,
    dailySalesTrend,
  };
}

// ----------------------------------------------------------------------
// 2. PRODUCT REPORT SERVICE (Discount- & Refund-Adjusted)
// ----------------------------------------------------------------------
export async function getProductReport(businessId: string, filter?: ReportFilter) {
  const products = await prisma.product.findMany({
    where: { businessId, isActive: true },
    include: {
      batchItems: {
        where: {
          batch: { status: "ACTIVE" },
          quantityRemaining: { gt: 0 },
        },
        select: {
          quantityRemaining: true,
          unitCost: true,
        },
      },
    },
  });

  const { startDate, endDate } = getBusinessDayBounds(
    filter?.quickRange,
    filter?.startDate,
    filter?.endDate
  );

  const sales = await prisma.sale.findMany({
    where: {
      businessId,
      status: { not: "VOIDED" },
      ...(startDate || endDate
        ? {
            saleDate: {
              ...(startDate ? { gte: startDate } : {}),
              ...(endDate ? { lte: endDate } : {}),
            },
          }
        : {}),
    },
    include: {
      saleItems: {
        include: {
          product: { select: { id: true, name: true, sku: true, category: true } },
          batch: { select: { id: true, reference: true } },
        },
      },
      refunds: { include: { items: true } },
      salePayments: { where: { isVoided: false } },
    },
  });

  const engine = computeFinancialSummary({ sales });
  const productMetricsMap = new Map(engine.products.map((p) => [p.productId, p]));

  let totalInventoryValue = 0;
  let totalStockCount = 0;
  let totalUnitsSold = 0;

  const productDetails = products.map((p) => {
    const currentStock = p.batchItems.reduce((sum, bi) => sum + bi.quantityRemaining, 0);
    const estimatedValue = p.batchItems.reduce(
      (sum, bi) => sum + bi.quantityRemaining * bi.unitCost.toNumber(),
      0
    );

    totalStockCount += currentStock;
    totalInventoryValue += estimatedValue;

    const m = productMetricsMap.get(p.id);
    const unitsSold = m ? m.netUnitsSold : 0;
    const revenue = m ? m.netRevenue : 0;
    const cost = m ? m.netCogs : 0;
    const profit = m ? m.netProfit : 0;

    totalUnitsSold += unitsSold;

    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category,
      brand: p.brand,
      sellingPrice: p.sellingPrice.toNumber(),
      defaultCostPrice: p.defaultCostPrice.toNumber(),
      currentStock,
      lowStockThreshold: p.lowStockThreshold,
      stockValue: roundCurrency(estimatedValue),
      unitsSold,
      grossRevenue: m ? m.grossRevenue : 0,
      allocatedDiscount: m ? m.allocatedDiscount : 0,
      refundedRevenue: m ? m.refundedRevenue : 0,
      revenue,
      cost,
      profit,
      margin: m ? m.marginPercent : 0,
      isLowStock: currentStock <= p.lowStockThreshold && currentStock > 0,
      isOutOfStock: currentStock === 0,
    };
  });

  totalInventoryValue = roundCurrency(totalInventoryValue);

  const topSellingProducts = [...productDetails]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const mostProfitableProducts = [...productDetails]
    .sort((a, b) => b.profit - a.profit)
    .slice(0, 10);

  const lowStockProducts = productDetails.filter((p) => p.isLowStock);
  const outOfStockProducts = productDetails.filter((p) => p.isOutOfStock);

  return {
    totalProductsCount: products.length,
    totalStockCount,
    totalInventoryValue,
    totalUnitsSold,
    reconciliation: engine.reconciliation,
    topSellingProducts,
    mostProfitableProducts,
    lowStockProducts,
    outOfStockProducts,
    allProducts: productDetails,
  };
}

// ----------------------------------------------------------------------
// 3. BATCH REPORT SERVICE (Discount- & Refund-Adjusted)
// ----------------------------------------------------------------------
export async function getBatchReport(businessId: string, filter?: ReportFilter) {
  const batchWhere: Prisma.BatchWhereInput = {
    businessId,
    ...(filter?.startDate || filter?.endDate
      ? {
          purchaseDate: {
            ...(filter?.startDate ? { gte: filter.startDate } : {}),
            ...(filter?.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const batches = await prisma.batch.findMany({
    where: batchWhere,
    orderBy: { purchaseDate: "desc" },
    include: {
      supplier: { select: { id: true, name: true } },
      batchItems: {
        include: {
          product: { select: { name: true } },
        },
      },
      expenses: {
        where: { status: { notIn: ["CANCELLED", "REVERSED"] } },
        select: { id: true, amount: true, amountPesewas: true, batchId: true, status: true },
      },
    },
  });

  const batchIds = batches.map((b) => b.id);
  const [sales, txnGroups] =
    batchIds.length > 0
      ? await Promise.all([
          prisma.sale.findMany({
            where: {
              businessId,
              status: { not: "VOIDED" },
              saleItems: { some: { batchId: { in: batchIds } } },
            },
            include: {
              saleItems: {
                include: {
                  product: { select: { id: true, name: true, sku: true, category: true } },
                  batch: { select: { id: true, reference: true } },
                },
              },
              refunds: { include: { items: true } },
            },
          }),
          prisma.inventoryTransaction.groupBy({
            by: ["batchId", "type"],
            where: {
              businessId,
              batchId: { in: batchIds },
            },
            _sum: { quantity: true },
          }),
        ])
      : [[], []];

  const movementsByBatch = new Map<string, BatchInventoryMovements>();
  for (const row of txnGroups) {
    if (!row.batchId) continue;
    const cur = movementsByBatch.get(row.batchId) || {
      soldUnits: 0,
      resalableReturnUnits: 0,
      damagedUnits: 0,
      lossUnits: 0,
      testerUnits: 0,
      adjustmentOutUnits: 0,
      adjustmentInUnits: 0,
    };
    const qty = row._sum.quantity || 0;
    if (row.type === "SALE") cur.soldUnits += qty;
    else if (row.type === "RETURN") cur.resalableReturnUnits += qty;
    else if (row.type === "DAMAGE") cur.damagedUnits += qty;
    else if (row.type === "LOSS") cur.lossUnits += qty;
    else if (row.type === "TESTER") cur.testerUnits += qty;
    else if (row.type === "ADJUSTMENT_OUT") cur.adjustmentOutUnits += qty;
    else if (row.type === "ADJUSTMENT_IN") cur.adjustmentInUnits += qty;
    movementsByBatch.set(row.batchId, cur);
  }

  const batchInputs: FinancialBatchInput[] = batches.map((b) => {
    const initialQuantity = b.batchItems.reduce((sum, item) => sum + item.quantityPurchased, 0);
    const remainingQuantity = b.batchItems.reduce((sum, item) => sum + item.quantityRemaining, 0);
    const invMov = movementsByBatch.get(b.id);
    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      totalInvestment: b.totalInvestment,
      supplierName: b.supplier?.name || null,
      purchasedUnits: initialQuantity,
      remainingUnits: remainingQuantity,
      inventoryMovements:
        b.salesHistoryStatus !== "UNVERIFIED_LEGACY" ? invMov : undefined,
    };
  });

  const allExpenses = batches.flatMap((b) => b.expenses);
  const engine = computeFinancialSummary({ sales, expenses: allExpenses, batches: batchInputs });
  const engineBatchMap = new Map(engine.batches.map((b) => [b.id, b]));

  let totalInvestmentAllBatches = 0;
  let totalRevenueAllBatches = 0;
  let totalBatchProfit = 0;

  const batchDetails = batches.map((b) => {
    const purchaseCost = b.purchaseCost.toNumber();
    const additionalCosts = b.additionalCosts.toNumber();
    const totalInvestment = b.totalInvestment.toNumber();
    totalInvestmentAllBatches += totalInvestment;

    const initialQuantity = b.batchItems.reduce((sum, item) => sum + item.quantityPurchased, 0);
    const remainingQuantity = b.batchItems.reduce((sum, item) => sum + item.quantityRemaining, 0);
    const quantitySold = Math.max(0, initialQuantity - remainingQuantity);

    const metrics = engineBatchMap.get(b.id);
    const totalRevenue = metrics ? metrics.netSales : 0;
    const totalCostOfSold = metrics ? metrics.netCogs : 0;
    const realizedGrossProfit = metrics ? metrics.grossProfit : 0;
    const expensesAllocated = metrics ? metrics.linkedExpenses : 0;
    const netBatchProfit = metrics ? metrics.netProfit : 0;

    totalRevenueAllBatches += totalRevenue;
    totalBatchProfit += netBatchProfit;

    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      purchaseDate: b.purchaseDate,
      purchaseCost,
      additionalCosts,
      totalInvestment,
      initialQuantity,
      remainingQuantity,
      quantitySold,
      grossSales: metrics ? metrics.grossSales : 0,
      discounts: metrics ? metrics.discounts : 0,
      refunds: metrics ? metrics.refunds : 0,
      totalRevenue,
      totalCostOfSold,
      realizedGrossProfit,
      expensesAllocated,
      netBatchProfit,
      roiPercentage: metrics ? metrics.roiPercent : 0,
      sellThroughRate: calculatePercentage(quantitySold, initialQuantity),
      itemsCount: b.batchItems.length,
    };
  });

  return {
    totalBatchesCount: batches.length,
    activeBatchesCount: batches.filter((b) => b.status === "ACTIVE").length,
    completedBatchesCount: batches.filter((b) => b.status === "COMPLETED").length,
    totalInvestmentAllBatches: roundCurrency(totalInvestmentAllBatches),
    totalRevenueAllBatches: roundCurrency(totalRevenueAllBatches),
    totalBatchProfit: roundCurrency(totalBatchProfit),
    reconciliation: engine.reconciliation,
    batches: batchDetails,
  };
}

// ----------------------------------------------------------------------
// 4. EXPENSE REPORT SERVICE
// ----------------------------------------------------------------------
export async function getExpenseReport(businessId: string, filter?: ReportFilter) {
  const expenseWhere: Prisma.ExpenseWhereInput = {
    businessId,
    status: { notIn: ["CANCELLED", "REVERSED"] },
    ...(filter?.startDate || filter?.endDate
      ? {
          expenseDate: {
            ...(filter?.startDate ? { gte: filter.startDate } : {}),
            ...(filter?.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const aggregate = await prisma.expense.aggregate({
    where: expenseWhere,
    _sum: { amount: true },
    _count: { id: true },
  });

  const totalExpenses = roundCurrency(aggregate._sum.amount?.toNumber() || 0);
  const expenseCount = aggregate._count.id || 0;
  const averageExpense = expenseCount > 0 ? roundCurrency(totalExpenses / expenseCount) : 0;

  const categoryGrouped = await prisma.expense.groupBy({
    by: ["category"],
    where: expenseWhere,
    _sum: { amount: true },
    _count: { id: true },
  });

  const categoryBreakdown = categoryGrouped.map((item) => {
    const amount = roundCurrency(item._sum.amount?.toNumber() || 0);
    return {
      category: item.category,
      amount,
      count: item._count.id,
      percentage: calculatePercentage(amount, totalExpenses),
    };
  });

  const expensesList = await prisma.expense.findMany({
    where: expenseWhere,
    orderBy: { expenseDate: "desc" },
    include: {
      batch: { select: { reference: true } },
    },
  });

  let batchExpensesTotal = 0;
  let generalExpensesTotal = 0;
  const dailyExpenseMap = new Map<string, number>();

  expensesList.forEach((exp) => {
    const amt = exp.amount.toNumber();
    if (exp.batchId) batchExpensesTotal += amt;
    else generalExpensesTotal += amt;

    const dateKey = exp.expenseDate.toISOString().split("T")[0];
    dailyExpenseMap.set(dateKey, roundCurrency((dailyExpenseMap.get(dateKey) || 0) + amt));
  });

  const dailyExpenseTrend = Array.from(dailyExpenseMap.entries())
    .map(([date, amount]) => ({ date, amount }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalExpenses,
    expenseCount,
    averageExpense,
    batchExpensesTotal: roundCurrency(batchExpensesTotal),
    generalExpensesTotal: roundCurrency(generalExpensesTotal),
    categoryBreakdown,
    dailyExpenseTrend,
    expensesList: expensesList.map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      amount: e.amount.toNumber(),
      expenseDate: e.expenseDate,
      batchReference: e.batch?.reference || null,
      notes: e.notes,
    })),
  };
}

// ----------------------------------------------------------------------
// 5. PROFIT REPORT SERVICE
// ----------------------------------------------------------------------
export async function getProfitReport(businessId: string, filter?: ReportFilter) {
  const salesReport = await getSalesReport(businessId, filter);
  const expenseReport = await getExpenseReport(businessId, filter);

  const totalRevenue = salesReport.summary.totalSalesRevenue;
  const totalCostOfGoods = salesReport.summary.totalCostOfGoods;
  const totalGrossProfit = salesReport.summary.totalGrossProfit;
  const grossMarginPercentage = calculatePercentage(totalGrossProfit, totalRevenue);

  const totalExpenses = expenseReport.totalExpenses;
  const totalNetProfit = roundCurrency(totalGrossProfit - totalExpenses);
  const netMarginPercentage = calculatePercentage(totalNetProfit, totalRevenue);

  const allocationWhere: Prisma.ProfitAllocationWhereInput = {
    businessId,
    ...(filter?.startDate || filter?.endDate
      ? {
          allocationDate: {
            ...(filter?.startDate ? { gte: filter.startDate } : {}),
            ...(filter?.endDate ? { lte: filter.endDate } : {}),
          },
        }
      : {}),
  };

  const allocationsGrouped = await prisma.profitAllocation.groupBy({
    by: ["type"],
    where: allocationWhere,
    _sum: { amount: true },
  });

  let savingsAllocated = 0;
  let needsAllocated = 0;
  let wantsAllocated = 0;

  allocationsGrouped.forEach((item) => {
    const amt = roundCurrency(item._sum.amount?.toNumber() || 0);
    if (item.type === "SAVINGS") savingsAllocated = amt;
    if (item.type === "NEEDS") needsAllocated = amt;
    if (item.type === "WANTS") wantsAllocated = amt;
  });

  const totalAllocated = roundCurrency(savingsAllocated + needsAllocated + wantsAllocated);
  const remainingAllocatableProfit = Math.max(0, roundCurrency(totalNetProfit - totalAllocated));

  // Monthly Profit Trend (Voided sales excluded cleanly)
  const monthlyTrendMap = new Map<
    string,
    { revenue: number; cogs: number; grossProfit: number; expenses: number; netProfit: number }
  >();

  salesReport.sales.forEach((sale: any) => {
    if (sale.status === "VOIDED") return;
    const ds = deriveSaleFinancials(sale);
    const sDate = sale.saleDate ? new Date(sale.saleDate) : new Date(sale.createdAt);
    const monthKey = sDate.toISOString().slice(0, 7);
    const existing = monthlyTrendMap.get(monthKey) || {
      revenue: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
    };

    existing.revenue = roundCurrency(existing.revenue + fromPesewas(ds.netSalesPesewas));
    existing.cogs = roundCurrency(existing.cogs + fromPesewas(ds.netCogsPesewas));
    existing.grossProfit = roundCurrency(existing.grossProfit + fromPesewas(ds.grossProfitPesewas));
    monthlyTrendMap.set(monthKey, existing);
  });

  expenseReport.expensesList.forEach((exp) => {
    const monthKey = exp.expenseDate.toISOString().slice(0, 7);
    const existing = monthlyTrendMap.get(monthKey) || {
      revenue: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
    };

    existing.expenses = roundCurrency(existing.expenses + exp.amount);
    monthlyTrendMap.set(monthKey, existing);
  });

  const monthlyProfitTrend = Array.from(monthlyTrendMap.entries())
    .map(([month, data]) => ({
      month,
      revenue: data.revenue,
      cogs: data.cogs,
      grossProfit: data.grossProfit,
      expenses: data.expenses,
      netProfit: roundCurrency(data.grossProfit - data.expenses),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  return {
    totalRevenue,
    totalCostOfGoods,
    totalGrossProfit,
    grossMarginPercentage,
    totalExpenses,
    totalNetProfit,
    netMarginPercentage,
    allocations: {
      savings: savingsAllocated,
      needs: needsAllocated,
      wants: wantsAllocated,
      totalAllocated,
      remainingAllocatableProfit,
    },
    monthlyProfitTrend,
  };
}
