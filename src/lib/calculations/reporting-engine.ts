/**
 * Avencia Business OS — Centralized Financial Reporting & Transaction Integrity Engine
 * Pure, deterministic, integer-pesewa calculations (Spec v1.0).
 * Zero runtime Prisma/DOM dependencies so it executes identically on server, client, and Node test runner.
 */

export type NumericLike =
  | number
  | string
  | bigint
  | { toNumber?: () => number; toString?: () => string }
  | null
  | undefined;

export function toPesewas(value: NumericLike): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 100) : 0;
  }
  if (typeof value === "object") {
    if (typeof value.toNumber === "function") {
      const n = value.toNumber();
      return Number.isFinite(n) ? Math.round(n * 100) : 0;
    }
    const parsed = parseFloat(String(value));
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  }
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

export function fromPesewas(pesewas: number): number {
  if (!Number.isFinite(pesewas)) return 0;
  return Math.round(pesewas) / 100;
}

export function calculateMarginPercent(profitPesewas: number, revenuePesewas: number): number {
  if (revenuePesewas <= 0) return 0;
  return Math.round((profitPesewas / revenuePesewas) * 10000) / 100;
}

export interface DiscountLineInput {
  id: string;
  lineRevenuePesewas: number;
}

/**
 * Deterministically distributes an order-level discount (in integer pesewas)
 * proportionally across sale items using Largest Remainder (Hamilton) method.
 *
 * Guarantees:
 * - Sum of allocated discounts equals effectiveDiscount = min(orderDiscount, totalLineRevenue)
 * - No line receives a discount greater than its own lineRevenuePesewas
 * - Zero-subtotal / non-positive discount orders return 0 for all lines safely
 * - Tie-breaking is deterministic by `id` ascending
 */
export function allocateOrderDiscountPesewas(
  orderDiscountPesewas: number,
  lines: DiscountLineInput[]
): Map<string, number> {
  const result = new Map<string, number>();
  for (const l of lines) {
    result.set(l.id, 0);
  }

  const cleanDiscount = Math.max(0, Math.round(orderDiscountPesewas));
  if (cleanDiscount <= 0 || lines.length === 0) {
    return result;
  }

  const eligible = lines.map((l) => ({
    id: l.id,
    rev: Math.max(0, Math.round(l.lineRevenuePesewas)),
  }));

  const totalLineRevenue = eligible.reduce((s, l) => s + l.rev, 0);
  if (totalLineRevenue <= 0) {
    return result;
  }

  const targetDiscount = Math.min(cleanDiscount, totalLineRevenue);

  const computed = eligible.map((l) => {
    if (l.rev <= 0) {
      return { id: l.id, rev: l.rev, alloc: 0, remNum: -1 };
    }
    const num = targetDiscount * l.rev;
    const floorVal = Math.min(l.rev, Math.floor(num / totalLineRevenue));
    const remNum = num - floorVal * totalLineRevenue;
    return { id: l.id, rev: l.rev, alloc: floorVal, remNum };
  });

  let allocatedSum = computed.reduce((s, c) => s + c.alloc, 0);
  let remainingToDistribute = targetDiscount - allocatedSum;

  // Distribute leftover pesewas to lines with largest remainder (tie-break: id ASC)
  const orderForRemainder = [...computed].sort((a, b) => {
    if (b.remNum !== a.remNum) return b.remNum - a.remNum;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  let guard = 0;
  while (remainingToDistribute > 0 && guard < orderForRemainder.length * 4) {
    let progressed = false;
    for (const item of orderForRemainder) {
      if (remainingToDistribute <= 0) break;
      if (item.alloc < item.rev) {
        item.alloc += 1;
        remainingToDistribute -= 1;
        allocatedSum += 1;
        progressed = true;
      }
    }
    if (!progressed) break;
    guard++;
  }

  for (const c of computed) {
    result.set(c.id, c.alloc);
  }
  return result;
}

export interface FinancialSaleItemInput {
  id: string;
  productId?: string | null;
  productName?: string | null;
  sku?: string | null;
  category?: string | null;
  batchId?: string | null;
  batchReference?: string | null;
  product?: { id?: string; name?: string | null; sku?: string | null; category?: string | null } | null;
  batch?: { id?: string; reference?: string | null } | null;
  quantity: number;
  unitPrice?: NumericLike;
  unitCost?: NumericLike;
  revenue: NumericLike;
  cost: NumericLike;
  costPesewas?: NumericLike;
  profit?: NumericLike;
}

export interface FinancialRefundItemInput {
  saleItemId: string;
  quantity: number;
  refundAmount?: NumericLike;
  refundAmountPesewas?: NumericLike;
  returnCondition?: string;
  restockedQuantity?: number;
  reversedCogs?: NumericLike;
  reversedCogsPesewas?: NumericLike;
}

export interface FinancialRefundInput {
  id?: string;
  refundAmount?: NumericLike;
  refundAmountPesewas?: NumericLike;
  cashRefunded?: NumericLike;
  cashRefundedPesewas?: NumericLike;
  creditApplied?: NumericLike;
  creditAppliedPesewas?: NumericLike;
  returnedCogs?: NumericLike;
  returnedCogsPesewas?: NumericLike;
  items?: FinancialRefundItemInput[];
}

export interface FinancialSalePaymentInput {
  amount: NumericLike;
  isVoided?: boolean;
  paymentMethod?: string;
}

export interface FinancialSaleInput {
  id: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  subtotal?: NumericLike;
  discount?: NumericLike;
  totalAmount?: NumericLike;
  totalCost?: NumericLike;
  grossProfit?: NumericLike;
  amountPaid?: NumericLike;
  balanceDue?: NumericLike;
  saleItems?: FinancialSaleItemInput[];
  refunds?: FinancialRefundInput[];
  salePayments?: FinancialSalePaymentInput[];
}

export interface DerivedSaleLineFinancials {
  saleItemId: string;
  saleId: string;
  productId: string;
  productName: string;
  sku: string;
  category: string;
  batchId: string | null;
  batchReference: string | null;
  quantity: number;
  refundedQuantity: number;
  netQuantity: number;
  restockedQuantity: number;
  grossRevenuePesewas: number;
  allocatedDiscountPesewas: number;
  adjustedRevenuePesewas: number;
  refundedRevenuePesewas: number;
  netRevenuePesewas: number;
  grossCogsPesewas: number;
  reversedCogsPesewas: number;
  netCogsPesewas: number;
  adjustedProfitPesewas: number;
  netProfitPesewas: number;
}

export interface DerivedSaleFinancials {
  saleId: string;
  status: string;
  paymentMethod: string;
  grossSalesPesewas: number;
  discountPesewas: number;
  refundedRevenuePesewas: number;
  netSalesPesewas: number;
  grossCogsPesewas: number;
  reversedCogsPesewas: number;
  netCogsPesewas: number;
  grossProfitPesewas: number;
  cashCollectedPesewas: number;
  cashRefundedPesewas: number;
  creditAppliedPesewas: number;
  outstandingBalancePesewas: number;
  lines: DerivedSaleLineFinancials[];
}

/**
 * Computes derived, discount-allocated & refund-adjusted financials for a single Sale
 * without mutating original Sale or SaleItem values.
 */
export function deriveSaleFinancials(sale: FinancialSaleInput): DerivedSaleFinancials {
  const rawItems = sale.saleItems || [];

  const lineGrossInputs = rawItems.map((it) => {
    const revPesewas = toPesewas(it.revenue);
    const costP =
      it.costPesewas !== null && it.costPesewas !== undefined
        ? Number(it.costPesewas)
        : toPesewas(it.cost);
    return {
      raw: it,
      revPesewas: Math.max(0, revPesewas),
      costPesewas: Math.max(0, costP),
    };
  });

  const itemsSumPesewas = lineGrossInputs.reduce((s, l) => s + l.revPesewas, 0);
  const rawSubtotalPesewas =
    sale.subtotal !== undefined && sale.subtotal !== null
      ? toPesewas(sale.subtotal)
      : itemsSumPesewas > 0
      ? itemsSumPesewas
      : toPesewas(sale.totalAmount) + toPesewas(sale.discount);

  const rawDiscountPesewas = Math.max(0, toPesewas(sale.discount));
  const discountMap = allocateOrderDiscountPesewas(
    rawDiscountPesewas,
    lineGrossInputs.map((l) => ({ id: l.raw.id, lineRevenuePesewas: l.revPesewas }))
  );

  // Aggregate refund items by saleItemId
  const refundItemByLine = new Map<
    string,
    { qty: number; revPesewas: number; cogsPesewas: number; restockedQty: number }
  >();
  let totalRefundAmountPesewas = 0;
  let totalCashRefundedPesewas = 0;
  let totalCreditAppliedPesewas = 0;
  let totalReturnedCogsPesewas = 0;

  for (const ref of sale.refunds || []) {
    const refAmt =
      ref.refundAmountPesewas !== undefined && ref.refundAmountPesewas !== null
        ? Number(ref.refundAmountPesewas)
        : toPesewas(ref.refundAmount);
    const cashRef =
      ref.cashRefundedPesewas !== undefined && ref.cashRefundedPesewas !== null
        ? Number(ref.cashRefundedPesewas)
        : toPesewas(ref.cashRefunded);
    const credApp =
      ref.creditAppliedPesewas !== undefined && ref.creditAppliedPesewas !== null
        ? Number(ref.creditAppliedPesewas)
        : toPesewas(ref.creditApplied);
    const retCogs =
      ref.returnedCogsPesewas !== undefined && ref.returnedCogsPesewas !== null
        ? Number(ref.returnedCogsPesewas)
        : toPesewas(ref.returnedCogs);

    totalRefundAmountPesewas += Math.max(0, refAmt);
    totalCashRefundedPesewas += Math.max(0, cashRef);
    totalCreditAppliedPesewas += Math.max(0, credApp);
    totalReturnedCogsPesewas += Math.max(0, retCogs);

    for (const ri of ref.items || []) {
      const prev = refundItemByLine.get(ri.saleItemId) || {
        qty: 0,
        revPesewas: 0,
        cogsPesewas: 0,
        restockedQty: 0,
      };
      const lineRefRev =
        ri.refundAmountPesewas !== undefined && ri.refundAmountPesewas !== null
          ? Number(ri.refundAmountPesewas)
          : toPesewas(ri.refundAmount);
      const lineRefCogs =
        ri.reversedCogsPesewas !== undefined && ri.reversedCogsPesewas !== null
          ? Number(ri.reversedCogsPesewas)
          : toPesewas(ri.reversedCogs);

      prev.qty += Math.max(0, Number(ri.quantity || 0));
      prev.revPesewas += Math.max(0, lineRefRev);
      prev.cogsPesewas += Math.max(0, lineRefCogs);
      prev.restockedQty += Math.max(0, Number(ri.restockedQuantity || 0));
      refundItemByLine.set(ri.saleItemId, prev);
    }
  }

  const lines: DerivedSaleLineFinancials[] = lineGrossInputs.map(({ raw, revPesewas, costPesewas }) => {
    const allocDisc = discountMap.get(raw.id) || 0;
    const adjustedRev = Math.max(0, revPesewas - allocDisc);
    const refStats = refundItemByLine.get(raw.id) || {
      qty: 0,
      revPesewas: 0,
      cogsPesewas: 0,
      restockedQty: 0,
    };
    const clampedRefundRev = Math.min(adjustedRev, refStats.revPesewas);
    const clampedReversedCogs = Math.min(costPesewas, refStats.cogsPesewas);
    const netRev = Math.max(0, adjustedRev - clampedRefundRev);
    const netCogs = Math.max(0, costPesewas - clampedReversedCogs);

    const productId = raw.productId || raw.product?.id || raw.productName || raw.product?.name || raw.id;
    const productName = raw.productName || raw.product?.name || "Perfume";
    const sku = raw.sku || raw.product?.sku || "-";
    const category = raw.category || raw.product?.category || "Perfumes";
    const batchId = raw.batchId ?? raw.batch?.id ?? null;
    const batchReference = raw.batchReference ?? raw.batch?.reference ?? null;

    return {
      saleItemId: raw.id,
      saleId: sale.id,
      productId,
      productName,
      sku,
      category,
      batchId,
      batchReference,
      quantity: raw.quantity,
      refundedQuantity: Math.min(raw.quantity, refStats.qty),
      netQuantity: Math.max(0, raw.quantity - refStats.qty),
      restockedQuantity: refStats.restockedQty,
      grossRevenuePesewas: revPesewas,
      allocatedDiscountPesewas: allocDisc,
      adjustedRevenuePesewas: adjustedRev,
      refundedRevenuePesewas: clampedRefundRev,
      netRevenuePesewas: netRev,
      grossCogsPesewas: costPesewas,
      reversedCogsPesewas: clampedReversedCogs,
      netCogsPesewas: netCogs,
      adjustedProfitPesewas: adjustedRev - costPesewas,
      netProfitPesewas: netRev - netCogs,
    };
  });

  // Compute order-level totals anchored on Sale record
  const effectiveDiscountPesewas =
    lines.length > 0
      ? lines.reduce((s, l) => s + l.allocatedDiscountPesewas, 0)
      : Math.min(rawSubtotalPesewas, rawDiscountPesewas);

  const lineRefundSumPesewas = lines.reduce((s, l) => s + l.refundedRevenuePesewas, 0);
  const refundedRevenuePesewas =
    lines.length > 0 && totalRefundAmountPesewas === lineRefundSumPesewas
      ? lineRefundSumPesewas
      : Math.min(Math.max(0, rawSubtotalPesewas - effectiveDiscountPesewas), totalRefundAmountPesewas);

  const grossCogsPesewas =
    lines.length > 0
      ? lines.reduce((s, l) => s + l.grossCogsPesewas, 0)
      : Math.max(0, toPesewas(sale.totalCost));

  const lineCogsRevSumPesewas = lines.reduce((s, l) => s + l.reversedCogsPesewas, 0);
  const reversedCogsPesewas =
    lines.length > 0 && totalReturnedCogsPesewas === lineCogsRevSumPesewas
      ? lineCogsRevSumPesewas
      : Math.min(grossCogsPesewas, totalReturnedCogsPesewas);

  const netSalesPesewas = Math.max(0, rawSubtotalPesewas - effectiveDiscountPesewas - refundedRevenuePesewas);
  const netCogsPesewas = Math.max(0, grossCogsPesewas - reversedCogsPesewas);
  const grossProfitPesewas = netSalesPesewas - netCogsPesewas;

  // Cash collected MUST come from payment records when available, never inferred solely from status
  const activePayments = (sale.salePayments || []).filter((p) => !p.isVoided);
  const cashCollectedPesewas =
    sale.salePayments !== undefined
      ? activePayments.reduce((s, p) => s + Math.max(0, toPesewas(p.amount)), 0)
      : Math.max(0, toPesewas(sale.amountPaid));

  const outstandingBalancePesewas =
    sale.balanceDue !== undefined && sale.balanceDue !== null
      ? Math.max(0, toPesewas(sale.balanceDue))
      : Math.max(0, netSalesPesewas - Math.max(0, cashCollectedPesewas - totalCashRefundedPesewas));

  return {
    saleId: sale.id,
    status: sale.status,
    paymentMethod: sale.paymentMethod || "CASH",
    grossSalesPesewas: rawSubtotalPesewas,
    discountPesewas: effectiveDiscountPesewas,
    refundedRevenuePesewas,
    netSalesPesewas,
    grossCogsPesewas,
    reversedCogsPesewas,
    netCogsPesewas,
    grossProfitPesewas,
    cashCollectedPesewas,
    cashRefundedPesewas: totalCashRefundedPesewas,
    creditAppliedPesewas: totalCreditAppliedPesewas,
    outstandingBalancePesewas,
    lines,
  };
}

export interface FinancialExpenseInput {
  id?: string;
  category?: string;
  amount: NumericLike;
  amountPesewas?: NumericLike;
  batchId?: string | null;
  batch?: { id?: string | null } | null;
  status?: string;
}

export interface FinancialBatchInput {
  id: string;
  reference: string;
  status: string;
  totalInvestment: NumericLike;
  supplierName?: string | null;
  purchasedUnits?: number;
  remainingUnits?: number;
}

export interface ProductPerformanceMetric {
  productId: string;
  name: string;
  sku: string;
  category: string;
  unitsSold: number;
  refundedUnits: number;
  netUnitsSold: number;
  grossRevenuePesewas: number;
  allocatedDiscountPesewas: number;
  refundedRevenuePesewas: number;
  netRevenuePesewas: number;
  netCogsPesewas: number;
  netProfitPesewas: number;
  grossRevenue: number;
  allocatedDiscount: number;
  refundedRevenue: number;
  netRevenue: number;
  netCogs: number;
  netProfit: number;
  marginPercent: number;
}

export interface BatchPerformanceMetric {
  id: string;
  reference: string;
  status: string;
  supplierName: string | null;
  purchasedUnits: number;
  remainingUnits: number;
  unitsSold: number;
  refundedUnits: number;
  sellThroughPct: number;
  totalInvestmentPesewas: number;
  grossSalesPesewas: number;
  discountsPesewas: number;
  refundsPesewas: number;
  netSalesPesewas: number;
  netCogsPesewas: number;
  grossProfitPesewas: number;
  linkedExpensesPesewas: number;
  netProfitPesewas: number;
  totalInvestment: number;
  grossSales: number;
  discounts: number;
  refunds: number;
  netSales: number;
  netCogs: number;
  grossProfit: number;
  linkedExpenses: number;
  netProfit: number;
  marginPercent: number;
  roiPercent: number;
}

export interface FinancialReconciliationResult {
  allPassed: boolean;
  discrepancies: string[];
  checks: {
    companyNetSalesMatches: boolean;
    companyGrossProfitMatches: boolean;
    companyNetProfitMatches: boolean;
    productRevenueReconciles: boolean;
    productProfitReconciles: boolean;
    batchRevenueReconciles: boolean;
  };
}

export interface FinancialSummaryResult {
  // Pesewa-exact company P&L
  grossSalesPesewas: number;
  totalDiscountsPesewas: number;
  totalRefundsPesewas: number;
  netSalesPesewas: number;
  grossCogsPesewas: number;
  returnedInventoryCogsPesewas: number;
  netCogsPesewas: number;
  grossProfitPesewas: number;
  operatingExpensesPesewas: number;
  netProfitPesewas: number;
  // GHS company P&L
  grossSales: number;
  totalDiscounts: number;
  totalRefunds: number;
  netSales: number;
  grossCogs: number;
  returnedInventoryCogs: number;
  netCogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  grossMarginPercent: number;
  avgOrderValue: number;
  // Separate cash & balances dimension
  cashCollectedPesewas: number;
  cashRefundedPesewas: number;
  netCashCollectedPesewas: number;
  outstandingBalancesPesewas: number;
  cashCollected: number;
  cashRefunded: number;
  netCashCollected: number;
  outstandingBalances: number;
  orderCounts: {
    activeTotal: number;
    completed: number;
    partial: number;
    unpaid: number;
    refunded: number;
    voided: number;
  };
  derivedSales: DerivedSaleFinancials[];
  products: ProductPerformanceMetric[];
  batches: BatchPerformanceMetric[];
  reconciliation: FinancialReconciliationResult;
}

/**
 * Authoritative central financial aggregation + reconciliation check (Spec v1.0).
 */
export function computeFinancialSummary(input: {
  sales: FinancialSaleInput[];
  expenses?: FinancialExpenseInput[];
  batches?: FinancialBatchInput[];
}): FinancialSummaryResult {
  const allSales = input.sales || [];
  const allExpenses = (input.expenses || []).filter(
    (e) => e.status !== "CANCELLED" && e.status !== "REVERSED"
  );
  const batchMetaList = input.batches || [];

  let voidedCount = 0;
  let completedCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let refundedCount = 0;

  const activeSales: FinancialSaleInput[] = [];
  for (const s of allSales) {
    if (s.status === "VOIDED") {
      voidedCount += 1;
      continue;
    }
    if (s.status === "COMPLETED") completedCount += 1;
    else if (s.status === "PARTIAL") partialCount += 1;
    else if (s.status === "UNPAID") unpaidCount += 1;
    else if (s.status === "REFUNDED") refundedCount += 1;
    activeSales.push(s);
  }

  const derivedSales = activeSales.map((s) => deriveSaleFinancials(s));

  let grossSalesPesewas = 0;
  let totalDiscountsPesewas = 0;
  let totalRefundsPesewas = 0;
  let netSalesPesewas = 0;
  let grossCogsPesewas = 0;
  let returnedInventoryCogsPesewas = 0;
  let netCogsPesewas = 0;
  let grossProfitPesewas = 0;
  let cashCollectedPesewas = 0;
  let cashRefundedPesewas = 0;
  let outstandingBalancesPesewas = 0;

  // Product & Batch aggregation maps
  const productMap = new Map<
    string,
    {
      productId: string;
      name: string;
      sku: string;
      category: string;
      unitsSold: number;
      refundedUnits: number;
      netUnitsSold: number;
      grossRevenuePesewas: number;
      allocatedDiscountPesewas: number;
      refundedRevenuePesewas: number;
      netRevenuePesewas: number;
      netCogsPesewas: number;
      netProfitPesewas: number;
    }
  >();

  const batchSalesMap = new Map<
    string,
    {
      reference: string;
      unitsSold: number;
      refundedUnits: number;
      grossSalesPesewas: number;
      discountsPesewas: number;
      refundsPesewas: number;
      netSalesPesewas: number;
      netCogsPesewas: number;
      grossProfitPesewas: number;
    }
  >();

  let allSalesHaveLineItems = true;
  let allLineItemsHaveBatch = true;

  for (const ds of derivedSales) {
    grossSalesPesewas += ds.grossSalesPesewas;
    totalDiscountsPesewas += ds.discountPesewas;
    totalRefundsPesewas += ds.refundedRevenuePesewas;
    netSalesPesewas += ds.netSalesPesewas;
    grossCogsPesewas += ds.grossCogsPesewas;
    returnedInventoryCogsPesewas += ds.reversedCogsPesewas;
    netCogsPesewas += ds.netCogsPesewas;
    grossProfitPesewas += ds.grossProfitPesewas;
    cashCollectedPesewas += ds.cashCollectedPesewas;
    cashRefundedPesewas += ds.cashRefundedPesewas;
    outstandingBalancesPesewas += ds.outstandingBalancePesewas;

    if (ds.lines.length === 0) {
      allSalesHaveLineItems = false;
    }

    for (const line of ds.lines) {
      // Product rollup (key by normalized productId or name)
      const pKey = line.productId;
      const prevP = productMap.get(pKey) || {
        productId: line.productId,
        name: line.productName,
        sku: line.sku,
        category: line.category,
        unitsSold: 0,
        refundedUnits: 0,
        netUnitsSold: 0,
        grossRevenuePesewas: 0,
        allocatedDiscountPesewas: 0,
        refundedRevenuePesewas: 0,
        netRevenuePesewas: 0,
        netCogsPesewas: 0,
        netProfitPesewas: 0,
      };
      prevP.unitsSold += line.quantity;
      prevP.refundedUnits += line.refundedQuantity;
      prevP.netUnitsSold += line.netQuantity;
      prevP.grossRevenuePesewas += line.grossRevenuePesewas;
      prevP.allocatedDiscountPesewas += line.allocatedDiscountPesewas;
      prevP.refundedRevenuePesewas += line.refundedRevenuePesewas;
      prevP.netRevenuePesewas += line.netRevenuePesewas;
      prevP.netCogsPesewas += line.netCogsPesewas;
      prevP.netProfitPesewas += line.netProfitPesewas;
      productMap.set(pKey, prevP);

      // Batch rollup
      if (!line.batchId) {
        allLineItemsHaveBatch = false;
      } else {
        const prevB = batchSalesMap.get(line.batchId) || {
          reference: line.batchReference || line.batchId,
          unitsSold: 0,
          refundedUnits: 0,
          grossSalesPesewas: 0,
          discountsPesewas: 0,
          refundsPesewas: 0,
          netSalesPesewas: 0,
          netCogsPesewas: 0,
          grossProfitPesewas: 0,
        };
        prevB.unitsSold += line.quantity;
        prevB.refundedUnits += line.refundedQuantity;
        prevB.grossSalesPesewas += line.grossRevenuePesewas;
        prevB.discountsPesewas += line.allocatedDiscountPesewas;
        prevB.refundsPesewas += line.refundedRevenuePesewas;
        prevB.netSalesPesewas += line.netRevenuePesewas;
        prevB.netCogsPesewas += line.netCogsPesewas;
        prevB.grossProfitPesewas += line.netProfitPesewas;
        batchSalesMap.set(line.batchId, prevB);
      }
    }
  }

  let operatingExpensesPesewas = 0;
  const batchExpensesMap = new Map<string, number>();
  for (const exp of allExpenses) {
    const amtP =
      exp.amountPesewas !== undefined && exp.amountPesewas !== null && Number(exp.amountPesewas) > 0
        ? Number(exp.amountPesewas)
        : toPesewas(exp.amount);
    operatingExpensesPesewas += Math.max(0, amtP);
    const bId = exp.batchId ?? exp.batch?.id ?? null;
    if (bId) {
      batchExpensesMap.set(bId, (batchExpensesMap.get(bId) || 0) + Math.max(0, amtP));
    }
  }

  const netProfitPesewas = grossProfitPesewas - operatingExpensesPesewas;
  const netCashCollectedPesewas = Math.max(0, cashCollectedPesewas - cashRefundedPesewas);

  const products: ProductPerformanceMetric[] = Array.from(productMap.values())
    .map((p) => ({
      ...p,
      grossRevenue: fromPesewas(p.grossRevenuePesewas),
      allocatedDiscount: fromPesewas(p.allocatedDiscountPesewas),
      refundedRevenue: fromPesewas(p.refundedRevenuePesewas),
      netRevenue: fromPesewas(p.netRevenuePesewas),
      netCogs: fromPesewas(p.netCogsPesewas),
      netProfit: fromPesewas(p.netProfitPesewas),
      marginPercent: calculateMarginPercent(p.netProfitPesewas, p.netRevenuePesewas),
    }))
    .sort((a, b) => b.netRevenuePesewas - a.netRevenuePesewas);

  const seenBatchIds = new Set<string>([
    ...batchMetaList.map((b) => b.id),
    ...Array.from(batchSalesMap.keys()),
  ]);
  const batchMetaMap = new Map(batchMetaList.map((b) => [b.id, b]));

  const batches: BatchPerformanceMetric[] = Array.from(seenBatchIds)
    .map((bId) => {
      const meta = batchMetaMap.get(bId);
      const salesStats = batchSalesMap.get(bId) || {
        reference: meta?.reference || bId,
        unitsSold: 0,
        refundedUnits: 0,
        grossSalesPesewas: 0,
        discountsPesewas: 0,
        refundsPesewas: 0,
        netSalesPesewas: 0,
        netCogsPesewas: 0,
        grossProfitPesewas: 0,
      };
      const linkedExpP = batchExpensesMap.get(bId) || 0;
      const netProfitP = salesStats.grossProfitPesewas - linkedExpP;
      const totalInvP = meta ? toPesewas(meta.totalInvestment) : 0;
      const purchased = meta?.purchasedUnits ?? salesStats.unitsSold;
      const remaining = meta?.remainingUnits ?? 0;
      const actualUnitsSold =
        meta?.purchasedUnits !== undefined && meta?.remainingUnits !== undefined
          ? Math.max(0, meta.purchasedUnits - meta.remainingUnits)
          : Math.max(0, salesStats.unitsSold - salesStats.refundedUnits);
      const sellThroughPct =
        purchased > 0 ? Math.round((actualUnitsSold / purchased) * 100) : 0;

      return {
        id: bId,
        reference: meta?.reference || salesStats.reference,
        status: meta?.status || "ACTIVE",
        supplierName: meta?.supplierName || null,
        purchasedUnits: purchased,
        remainingUnits: remaining,
        unitsSold: actualUnitsSold,
        refundedUnits: salesStats.refundedUnits,
        sellThroughPct,
        totalInvestmentPesewas: totalInvP,
        grossSalesPesewas: salesStats.grossSalesPesewas,
        discountsPesewas: salesStats.discountsPesewas,
        refundsPesewas: salesStats.refundsPesewas,
        netSalesPesewas: salesStats.netSalesPesewas,
        netCogsPesewas: salesStats.netCogsPesewas,
        grossProfitPesewas: salesStats.grossProfitPesewas,
        linkedExpensesPesewas: linkedExpP,
        netProfitPesewas: netProfitP,
        totalInvestment: fromPesewas(totalInvP),
        grossSales: fromPesewas(salesStats.grossSalesPesewas),
        discounts: fromPesewas(salesStats.discountsPesewas),
        refunds: fromPesewas(salesStats.refundsPesewas),
        netSales: fromPesewas(salesStats.netSalesPesewas),
        netCogs: fromPesewas(salesStats.netCogsPesewas),
        grossProfit: fromPesewas(salesStats.grossProfitPesewas),
        linkedExpenses: fromPesewas(linkedExpP),
        netProfit: fromPesewas(netProfitP),
        marginPercent: calculateMarginPercent(
          salesStats.grossProfitPesewas,
          salesStats.netSalesPesewas
        ),
        roiPercent: calculateMarginPercent(netProfitP, totalInvP),
      };
    })
    .sort((a, b) => b.netSalesPesewas - a.netSalesPesewas || b.totalInvestmentPesewas - a.totalInvestmentPesewas);

  // Reconciliation checks in exact integer pesewas (Section 11 of Spec)
  const companyNetSalesMatches =
    netSalesPesewas === grossSalesPesewas - totalDiscountsPesewas - totalRefundsPesewas;
  const companyGrossProfitMatches = grossProfitPesewas === netSalesPesewas - netCogsPesewas;
  const companyNetProfitMatches =
    netProfitPesewas === grossProfitPesewas - operatingExpensesPesewas;

  const productNetRevSum = products.reduce((s, p) => s + p.netRevenuePesewas, 0);
  const productNetProfitSum = products.reduce((s, p) => s + p.netProfitPesewas, 0);
  const productRevenueReconciles = !allSalesHaveLineItems || productNetRevSum === netSalesPesewas;
  const productProfitReconciles = !allSalesHaveLineItems || productNetProfitSum === grossProfitPesewas;

  const batchNetSalesSum = batches.reduce((s, b) => s + b.netSalesPesewas, 0);
  const batchRevenueReconciles =
    !allSalesHaveLineItems || !allLineItemsHaveBatch || batchNetSalesSum === netSalesPesewas;

  const discrepancies: string[] = [];
  if (!companyNetSalesMatches) {
    discrepancies.push(
      `Net Sales mismatch: ${netSalesPesewas} !== ${grossSalesPesewas} - ${totalDiscountsPesewas} - ${totalRefundsPesewas}`
    );
  }
  if (!companyGrossProfitMatches) {
    discrepancies.push(
      `Gross Profit mismatch: ${grossProfitPesewas} !== ${netSalesPesewas} - ${netCogsPesewas}`
    );
  }
  if (!companyNetProfitMatches) {
    discrepancies.push(
      `Net Profit mismatch: ${netProfitPesewas} !== ${grossProfitPesewas} - ${operatingExpensesPesewas}`
    );
  }
  if (!productRevenueReconciles) {
    discrepancies.push(
      `Product revenue sum (${productNetRevSum}p) !== Company Net Sales (${netSalesPesewas}p)`
    );
  }
  if (!productProfitReconciles) {
    discrepancies.push(
      `Product profit sum (${productNetProfitSum}p) !== Company Gross Profit (${grossProfitPesewas}p)`
    );
  }
  if (!batchRevenueReconciles) {
    discrepancies.push(
      `Batch revenue sum (${batchNetSalesSum}p) !== Company Net Sales (${netSalesPesewas}p)`
    );
  }

  return {
    grossSalesPesewas,
    totalDiscountsPesewas,
    totalRefundsPesewas,
    netSalesPesewas,
    grossCogsPesewas,
    returnedInventoryCogsPesewas,
    netCogsPesewas,
    grossProfitPesewas,
    operatingExpensesPesewas,
    netProfitPesewas,
    grossSales: fromPesewas(grossSalesPesewas),
    totalDiscounts: fromPesewas(totalDiscountsPesewas),
    totalRefunds: fromPesewas(totalRefundsPesewas),
    netSales: fromPesewas(netSalesPesewas),
    grossCogs: fromPesewas(grossCogsPesewas),
    returnedInventoryCogs: fromPesewas(returnedInventoryCogsPesewas),
    netCogs: fromPesewas(netCogsPesewas),
    grossProfit: fromPesewas(grossProfitPesewas),
    operatingExpenses: fromPesewas(operatingExpensesPesewas),
    netProfit: fromPesewas(netProfitPesewas),
    grossMarginPercent: calculateMarginPercent(grossProfitPesewas, netSalesPesewas),
    avgOrderValue:
      activeSales.length > 0 ? fromPesewas(Math.round(netSalesPesewas / activeSales.length)) : 0,
    cashCollectedPesewas,
    cashRefundedPesewas,
    netCashCollectedPesewas,
    outstandingBalancesPesewas,
    cashCollected: fromPesewas(cashCollectedPesewas),
    cashRefunded: fromPesewas(cashRefundedPesewas),
    netCashCollected: fromPesewas(netCashCollectedPesewas),
    outstandingBalances: fromPesewas(outstandingBalancesPesewas),
    orderCounts: {
      activeTotal: activeSales.length,
      completed: completedCount,
      partial: partialCount,
      unpaid: unpaidCount,
      refunded: refundedCount,
      voided: voidedCount,
    },
    derivedSales,
    products,
    batches,
    reconciliation: {
      allPassed: discrepancies.length === 0,
      discrepancies,
      checks: {
        companyNetSalesMatches,
        companyGrossProfitMatches,
        companyNetProfitMatches,
        productRevenueReconciles,
        productProfitReconciles,
        batchRevenueReconciles,
      },
    },
  };
}
