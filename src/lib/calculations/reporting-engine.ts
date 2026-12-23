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
  isZeroCostConfirmed?: boolean | null;
  profit?: NumericLike;
}

export interface ZeroCostConfirmationInput {
  unitCost: number;
  isZeroCostConfirmed?: boolean;
  zeroCostConfirmationReason?: string | null;
}

export interface ZeroCostConfirmationResult {
  isZeroCost: boolean;
  isZeroCostConfirmed: boolean;
  zeroCostConfirmationReason: string | null;
}

/**
 * Validates that a stock entry with zero unit cost has explicit owner confirmation
 * and an audit reason. Rejects unconfirmed zero-cost entries and negative costs.
 */
export function validateZeroCostConfirmation(
  input: ZeroCostConfirmationInput
): ZeroCostConfirmationResult {
  const unitCost = Number(input.unitCost);
  if (!Number.isFinite(unitCost) || unitCost < 0) {
    throw new Error("Unit cost must be a non-negative number.");
  }
  const roundedCostPesewas = Math.round(unitCost * 100);
  if (roundedCostPesewas > 0) {
    return {
      isZeroCost: false,
      isZeroCostConfirmed: false,
      zeroCostConfirmationReason: null,
    };
  }
  if (!input.isZeroCostConfirmed) {
    throw new Error(
      "Zero unit cost requires explicit owner confirmation that this stock genuinely has zero acquisition cost."
    );
  }
  const trimmedReason =
    typeof input.zeroCostConfirmationReason === "string"
      ? input.zeroCostConfirmationReason.trim()
      : "";
  if (trimmedReason.length < 3) {
    throw new Error(
      "Please enter a brief reason (at least 3 characters) explaining why this stock has zero acquisition cost."
    );
  }
  return {
    isZeroCost: true,
    isZeroCostConfirmed: true,
    zeroCostConfirmationReason: trimmedReason.slice(0, 250),
  };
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
  id?: string;
  amount: NumericLike;
  isVoided?: boolean;
  paymentMethod?: string;
  paymentDate?: string | Date | null;
  debtPaymentId?: string | null;
  paymentRef?: string | null;
  notes?: string | null;
}

export interface FinancialDebtPaymentAllocationInput {
  saleId: string;
  amountApplied: NumericLike;
}

export interface FinancialDebtPaymentInput {
  id: string;
  saleId?: string | null;
  amount: NumericLike;
  paymentMethod?: string;
  paymentDate?: string | Date | null;
  notes?: string | null;
  allocationBreakdown?: unknown;
}

export interface RecordedPaymentTransaction {
  id: string;
  saleId: string;
  paymentMethod: string;
  amountPesewas: number;
  paymentDate: string | null;
  source: "SALE_PAYMENT" | "DEBT_PAYMENT";
}

function normalizeMethodName(method?: string | null): string {
  const m = String(method || "CASH").trim().toUpperCase();
  return m === "MOMO" ? "MOBILE_MONEY" : m;
}

function toTimestampMs(val?: string | Date | null): number | null {
  if (!val) return null;
  const ms = val instanceof Date ? val.getTime() : Date.parse(String(val));
  return Number.isFinite(ms) ? ms : null;
}

export function isDebtPaymentRecordReversed(dp: FinancialDebtPaymentInput): boolean {
  if (toPesewas(dp.amount) <= 0) return true;
  if (dp.notes && dp.notes.includes("[REVERSED")) return true;
  if (
    dp.allocationBreakdown &&
    typeof dp.allocationBreakdown === "object" &&
    !Array.isArray(dp.allocationBreakdown) &&
    (dp.allocationBreakdown as Record<string, unknown>).reversed === true
  ) {
    return true;
  }
  return false;
}

export interface AmbiguousLegacyPaymentPair {
  saleId: string;
  salePaymentId: string;
  debtPaymentId: string;
  amountPesewas: number;
  paymentMethod: string;
  timeDeltaMs: number | null;
}

function isExplicitlyLinkedPair(
  sp: FinancialSalePaymentInput,
  dp: FinancialDebtPaymentInput
): boolean {
  if (sp.debtPaymentId && sp.debtPaymentId === dp.id) return true;
  if (
    sp.paymentRef &&
    (sp.paymentRef === dp.id || sp.paymentRef === `DEBT:${dp.id}`)
  ) {
    return true;
  }
  return false;
}

function isSameTransactionLegacyDualWrite(
  sp: FinancialSalePaymentInput,
  dp: FinancialDebtPaymentInput,
  allocAmtPesewas: number,
  dpMethod: string,
  dpTs: number | null
): boolean {
  // Never use a loose window or null-timestamp heuristic; require BOTH rows to come from
  // the exact same pre-FK recordDebtPayment dual-write transaction (identical "Debt ..." note
  // and timestamps <= 3 seconds apart).
  if (sp.debtPaymentId || sp.paymentRef) return false;
  if (toPesewas(sp.amount) !== allocAmtPesewas) return false;
  if (normalizeMethodName(sp.paymentMethod) !== dpMethod) return false;

  const spNote = (sp.notes || "").trim();
  const dpNote = (dp.notes || "").trim();
  if (!spNote || !dpNote || spNote !== dpNote || !/^debt\s/i.test(spNote)) {
    return false;
  }

  const spTs = toTimestampMs(sp.paymentDate);
  if (spTs === null || dpTs === null) return false;
  return Math.abs(spTs - dpTs) <= 3_000;
}

/**
 * Surfaces unlinked legacy SalePayment/DebtPayment pairs that share amount/method within 120s
 * so operators can review them transparently without silently dropping legitimate transactions.
 */
export function detectAmbiguousLegacyPaymentPairs(params: {
  saleId: string;
  salePayments?: FinancialSalePaymentInput[];
  debtPayments?: FinancialDebtPaymentInput[];
}): AmbiguousLegacyPaymentPair[] {
  const validSalePayments = (params.salePayments || []).filter(
    (sp) => !sp.isVoided && toPesewas(sp.amount) > 0
  );
  const ambiguous: AmbiguousLegacyPaymentPair[] = [];

  for (const dp of params.debtPayments || []) {
    if (isDebtPaymentRecordReversed(dp)) continue;
    let allocAmtPesewas = 0;
    if (Array.isArray(dp.allocationBreakdown)) {
      for (const entry of dp.allocationBreakdown as FinancialDebtPaymentAllocationInput[]) {
        if (entry && entry.saleId === params.saleId) {
          allocAmtPesewas += Math.max(0, toPesewas(entry.amountApplied));
        }
      }
    } else if (dp.saleId === params.saleId) {
      allocAmtPesewas = Math.max(0, toPesewas(dp.amount));
    }
    if (allocAmtPesewas <= 0) continue;

    const dpMethod = normalizeMethodName(dp.paymentMethod);
    const dpTs = toTimestampMs(dp.paymentDate);

    for (let i = 0; i < validSalePayments.length; i++) {
      const sp = validSalePayments[i];
      if (isExplicitlyLinkedPair(sp, dp)) continue;
      if (isSameTransactionLegacyDualWrite(sp, dp, allocAmtPesewas, dpMethod, dpTs)) continue;
      if (toPesewas(sp.amount) !== allocAmtPesewas) continue;
      if (normalizeMethodName(sp.paymentMethod) !== dpMethod) continue;

      const spTs = toTimestampMs(sp.paymentDate);
      const delta = spTs !== null && dpTs !== null ? Math.abs(spTs - dpTs) : null;
      if (delta === null || delta <= 120_000) {
        ambiguous.push({
          saleId: params.saleId,
          salePaymentId: sp.id || `sp-${params.saleId}-${i}`,
          debtPaymentId: dp.id,
          amountPesewas: allocAmtPesewas,
          paymentMethod: dpMethod,
          timeDeltaMs: delta,
        });
      }
    }
  }

  return ambiguous;
}

/**
 * Combines SalePayment and DebtPayment allocations for a single Sale while deduplicating
 * ONLY explicitly linked pairs (debtPaymentId / paymentRef) or verified same-tx pre-FK dual writes.
 * Ambiguous unlinked payments (e.g., two legitimate GH₵50 CASH payments 60s apart) are NEVER merged.
 */
export function mergeRecordedSalePayments(params: {
  saleId: string;
  salePayments?: FinancialSalePaymentInput[];
  debtPayments?: FinancialDebtPaymentInput[];
}): RecordedPaymentTransaction[] {
  const recorded: RecordedPaymentTransaction[] = [];
  const usedForDedup = new Set<number>();

  const validSalePayments = (params.salePayments || []).filter(
    (sp) => !sp.isVoided && toPesewas(sp.amount) > 0
  );

  for (let i = 0; i < validSalePayments.length; i++) {
    const sp = validSalePayments[i];
    const amtP = toPesewas(sp.amount);
    const ts = toTimestampMs(sp.paymentDate);
    recorded.push({
      id: sp.id || `sp-${params.saleId}-${i}`,
      saleId: params.saleId,
      paymentMethod: normalizeMethodName(sp.paymentMethod),
      amountPesewas: amtP,
      paymentDate: ts !== null ? new Date(ts).toISOString() : null,
      source: "SALE_PAYMENT",
    });
  }

  for (const dp of params.debtPayments || []) {
    if (isDebtPaymentRecordReversed(dp)) continue;

    let allocAmtPesewas = 0;
    if (Array.isArray(dp.allocationBreakdown)) {
      for (const entry of dp.allocationBreakdown as FinancialDebtPaymentAllocationInput[]) {
        if (entry && entry.saleId === params.saleId) {
          allocAmtPesewas += Math.max(0, toPesewas(entry.amountApplied));
        }
      }
    } else if (dp.saleId === params.saleId) {
      allocAmtPesewas = Math.max(0, toPesewas(dp.amount));
    }

    if (allocAmtPesewas <= 0) continue;

    const dpMethod = normalizeMethodName(dp.paymentMethod);
    const dpTs = toTimestampMs(dp.paymentDate);

    // 1. Primary deterministic check: explicit foreign key or paymentRef link
    let matchingIdx = validSalePayments.findIndex(
      (sp, idx) => !usedForDedup.has(idx) && isExplicitlyLinkedPair(sp, dp)
    );

    // 2. Narrow legacy pre-FK fallback: verified same-transaction identical "Debt ..." note within 3s
    if (matchingIdx < 0) {
      matchingIdx = validSalePayments.findIndex(
        (sp, idx) =>
          !usedForDedup.has(idx) &&
          isSameTransactionLegacyDualWrite(sp, dp, allocAmtPesewas, dpMethod, dpTs)
      );
    }

    if (matchingIdx >= 0) {
      usedForDedup.add(matchingIdx);
      continue;
    }

    recorded.push({
      id: `dp-${dp.id}-${params.saleId}`,
      saleId: params.saleId,
      paymentMethod: dpMethod,
      amountPesewas: allocAmtPesewas,
      paymentDate: dpTs !== null ? new Date(dpTs).toISOString() : null,
      source: "DEBT_PAYMENT",
    });
  }

  return recorded;
}

/**
 * Deterministic integer-pesewa proportional allocation (Largest-Remainder / Hamilton)
 * without floating-point rounding drift. Guarantees sum(allocations) === totalPesewas.
 */
export function allocateAmountAcrossGroupsPesewas(
  totalPesewas: number,
  groups: Array<{ id: string; weightPesewas: number }>
): Map<string, number> {
  const result = new Map<string, number>();
  for (const g of groups) result.set(g.id, 0);

  const cleanTotal = Math.max(0, Math.round(totalPesewas));
  if (cleanTotal <= 0 || groups.length === 0) return result;

  const cleanGroups = groups.map((g) => ({
    id: g.id,
    w: Math.max(0, Math.round(g.weightPesewas)),
  }));
  const sumWeights = cleanGroups.reduce((s, g) => s + g.w, 0);
  if (sumWeights <= 0) {
    result.set(cleanGroups[0].id, cleanTotal);
    return result;
  }

  const computed = cleanGroups.map((g) => {
    const num = cleanTotal * g.w;
    const base = Math.floor(num / sumWeights);
    const remNum = num - base * sumWeights;
    return { id: g.id, alloc: base, remNum };
  });

  let rem = cleanTotal - computed.reduce((s, c) => s + c.alloc, 0);
  const byRem = [...computed].sort((a, b) => {
    if (b.remNum !== a.remNum) return b.remNum - a.remNum;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  let idx = 0;
  while (rem > 0 && byRem.length > 0) {
    byRem[idx % byRem.length].alloc += 1;
    rem -= 1;
    idx += 1;
  }

  for (const c of computed) result.set(c.id, c.alloc);
  return result;
}

export interface RefundLineValidationInput {
  orderDiscountPesewas: number;
  saleItems: Array<{
    id: string;
    productId: string;
    batchId: string;
    quantity: number;
    revenue: number;
    cost: number;
    costPesewas?: number | null;
  }>;
  priorRefundItems: Array<{
    saleItemId: string;
    quantity: number;
    refundAmountPesewas: number;
    reversedCogsPesewas: number;
  }>;
  requestedItems: Array<{
    saleItemId: string;
    quantity: number;
    returnCondition: "RESALABLE" | "DAMAGED" | "NO_RETURN" | string;
  }>;
}

export interface ValidatedRefundLineOutput {
  saleItemId: string;
  productId: string;
  batchId: string;
  quantity: number;
  allocatedNetUnitPrice: number;
  refundAmountPesewas: number;
  returnCondition: "RESALABLE" | "DAMAGED" | "NO_RETURN";
  restockedQuantity: number;
  reversedCogsPesewas: number;
}

/**
 * Pure refund validator & proportional net-price calculator shared across
 * refunds.ts and the test suite so runtime validation matches reporting math 1:1.
 */
export function computeRefundLinesValidation(
  params: RefundLineValidationInput
): ValidatedRefundLineOutput[] {
  if (!params.requestedItems || params.requestedItems.length === 0) {
    throw new Error("At least one item must be selected for refund.");
  }

  const lineMap = new Map(params.saleItems.map((it) => [it.id, it]));
  const allocMap = allocateOrderDiscountPesewas(
    params.orderDiscountPesewas,
    params.saleItems.map((it) => ({
      id: it.id,
      lineRevenuePesewas: toPesewas(it.revenue),
    }))
  );

  const priorByLine = new Map<
    string,
    { qty: number; revP: number; cogsP: number }
  >();
  for (const pri of params.priorRefundItems) {
    const cur = priorByLine.get(pri.saleItemId) || { qty: 0, revP: 0, cogsP: 0 };
    cur.qty += pri.quantity;
    cur.revP += pri.refundAmountPesewas;
    cur.cogsP += pri.reversedCogsPesewas;
    priorByLine.set(pri.saleItemId, cur);
  }

  const seenLines = new Set<string>();
  const computedLines: ValidatedRefundLineOutput[] = [];

  for (const req of params.requestedItems) {
    const qty = Math.floor(Number(req.quantity));
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error("Refund quantity must be a positive integer.");
    }
    if (seenLines.has(req.saleItemId)) {
      throw new Error(`Duplicate saleItemId ${req.saleItemId} in refund request.`);
    }
    seenLines.add(req.saleItemId);

    const saleItem = lineMap.get(req.saleItemId);
    if (!saleItem) {
      throw new Error(`SaleItem ${req.saleItemId} does not belong to this sale.`);
    }

    const prior = priorByLine.get(req.saleItemId) || { qty: 0, revP: 0, cogsP: 0 };
    const remainingQty = saleItem.quantity - prior.qty;
    if (qty > remainingQty) {
      throw new Error(
        `Cannot refund ${qty} unit(s) of item ${req.saleItemId}: only ${remainingQty} refundable remaining.`
      );
    }

    const lineGrossP = toPesewas(saleItem.revenue);
    const lineAllocDiscP = allocMap.get(saleItem.id) || 0;
    const lineNetP = Math.max(0, lineGrossP - lineAllocDiscP);
    const remainingRevP = Math.max(0, lineNetP - prior.revP);

    const refundAmountPesewas =
      qty === remainingQty
        ? remainingRevP
        : Math.min(remainingRevP, Math.round((lineNetP * qty) / saleItem.quantity));

    const lineCostP =
      saleItem.costPesewas !== null && saleItem.costPesewas !== undefined
        ? Number(saleItem.costPesewas)
        : toPesewas(saleItem.cost);

    const cond = req.returnCondition as "RESALABLE" | "DAMAGED" | "NO_RETURN";
    const isResalable = cond === "RESALABLE";
    const remainingCogsP = Math.max(0, lineCostP - prior.cogsP);
    const reversedCogsPesewas = isResalable
      ? qty === remainingQty
        ? remainingCogsP
        : Math.min(remainingCogsP, Math.round((lineCostP * qty) / saleItem.quantity))
      : 0;

    computedLines.push({
      saleItemId: saleItem.id,
      productId: saleItem.productId,
      batchId: saleItem.batchId,
      quantity: qty,
      allocatedNetUnitPrice: fromPesewas(Math.round(lineNetP / saleItem.quantity)),
      refundAmountPesewas,
      returnCondition: cond,
      restockedQuantity: isResalable ? qty : 0,
      reversedCogsPesewas,
    });
  }

  return computedLines;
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
  debtPayments?: FinancialDebtPaymentInput[];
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
  isZeroCostConfirmed: boolean;
  hasUnverifiedZeroCost: boolean;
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
  legacyUnrecordedUpfrontPesewas: number;
  cashRefundedPesewas: number;
  creditAppliedPesewas: number;
  outstandingBalancePesewas: number;
  recordedPayments: RecordedPaymentTransaction[];
  lines: DerivedSaleLineFinancials[];
  unverifiedZeroCostLineCount: number;
  confirmedZeroCostLineCount: number;
  hasUnverifiedZeroCost: boolean;
  unverifiedZeroCostRevenuePesewas: number;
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
    const productName = raw.productName || raw.product?.name || "Product";
    const sku = raw.sku || raw.product?.sku || "-";
    const category = raw.category || raw.product?.category || "Uncategorized";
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
      isZeroCostConfirmed: Boolean(raw.isZeroCostConfirmed),
      hasUnverifiedZeroCost: costPesewas === 0 && !raw.isZeroCostConfirmed && netRev > 0,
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

  // Cash collected MUST come from actual recorded payment transactions when payment arrays are present,
  // never inferred solely from order status === "COMPLETED".
  const hasRecordedPaymentLedger =
    sale.salePayments !== undefined || sale.debtPayments !== undefined;
  const recordedPayments: RecordedPaymentTransaction[] = hasRecordedPaymentLedger
    ? mergeRecordedSalePayments({
        saleId: sale.id,
        salePayments: sale.salePayments,
        debtPayments: sale.debtPayments,
      })
    : Math.max(0, toPesewas(sale.amountPaid)) > 0
    ? [
        {
          id: `fallback-${sale.id}`,
          saleId: sale.id,
          paymentMethod: normalizeMethodName(sale.paymentMethod),
          amountPesewas: Math.max(0, toPesewas(sale.amountPaid)),
          paymentDate: null,
          source: "SALE_PAYMENT",
        },
      ]
    : [];

  const cashCollectedPesewas = recordedPayments.reduce(
    (s, p) => s + p.amountPesewas,
    0
  );
  const legacyUnrecordedUpfrontPesewas = hasRecordedPaymentLedger
    ? Math.max(0, toPesewas(sale.amountPaid) - cashCollectedPesewas)
    : 0;

  const outstandingBalancePesewas =
    sale.balanceDue !== undefined && sale.balanceDue !== null
      ? Math.max(0, toPesewas(sale.balanceDue))
      : Math.max(0, netSalesPesewas - Math.max(0, cashCollectedPesewas - totalCashRefundedPesewas));

  const unverifiedZeroCostLines = lines.filter((l) => l.hasUnverifiedZeroCost);
  const confirmedZeroCostLineCount = lines.filter(
    (l) => l.grossCogsPesewas === 0 && l.isZeroCostConfirmed
  ).length;
  const legacyUnverifiedZeroCost =
    lines.length === 0 && grossCogsPesewas === 0 && netSalesPesewas > 0;
  const unverifiedZeroCostLineCount =
    unverifiedZeroCostLines.length + (legacyUnverifiedZeroCost ? 1 : 0);
  const unverifiedZeroCostRevenuePesewas =
    lines.length > 0
      ? unverifiedZeroCostLines.reduce((sum, l) => sum + l.netRevenuePesewas, 0)
      : legacyUnverifiedZeroCost
      ? netSalesPesewas
      : 0;

  return {
    saleId: sale.id,
    status: sale.status,
    paymentMethod: normalizeMethodName(sale.paymentMethod),
    grossSalesPesewas: rawSubtotalPesewas,
    discountPesewas: effectiveDiscountPesewas,
    refundedRevenuePesewas,
    netSalesPesewas,
    grossCogsPesewas,
    reversedCogsPesewas,
    netCogsPesewas,
    grossProfitPesewas,
    cashCollectedPesewas,
    legacyUnrecordedUpfrontPesewas,
    cashRefundedPesewas: totalCashRefundedPesewas,
    creditAppliedPesewas: totalCreditAppliedPesewas,
    outstandingBalancePesewas,
    recordedPayments,
    lines,
    unverifiedZeroCostLineCount,
    confirmedZeroCostLineCount,
    hasUnverifiedZeroCost: unverifiedZeroCostLineCount > 0,
    unverifiedZeroCostRevenuePesewas,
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

export interface BatchInventoryMovements {
  soldUnits: number;
  resalableReturnUnits: number;
  damagedUnits: number;
  lossUnits: number;
  testerUnits: number;
  adjustmentOutUnits: number;
  adjustmentInUnits: number;
}

export interface FinancialBatchInput {
  id: string;
  reference: string;
  status: string;
  totalInvestment: NumericLike;
  supplierName?: string | null;
  purchasedUnits?: number;
  remainingUnits?: number;
  otherMovementUnits?: number;
  inventoryMovements?: BatchInventoryMovements;
  isDemo?: boolean;
}

export interface PaymentMethodBreakdownMetric {
  method: string;
  transactionCount: number;
  orderCount: number;
  amountPesewas: number;
  amount: number;
  sharePercent: number;
}

export function isDemoOrEmptyBatch(batch: {
  reference: string;
  purchasedUnits: number;
  totalInvestmentPesewas?: number;
  totalInvestment?: number;
  netSalesPesewas?: number;
  netSales?: number;
  isDemo?: boolean;
}): boolean {
  if (batch.isDemo) return true;
  const invP =
    batch.totalInvestmentPesewas !== undefined
      ? batch.totalInvestmentPesewas
      : toPesewas(batch.totalInvestment);
  const salesP =
    batch.netSalesPesewas !== undefined
      ? batch.netSalesPesewas
      : toPesewas(batch.netSales);
  if (batch.purchasedUnits === 0 && invP === 0 && salesP === 0) return true;
  if (
    /^(try\s+work|demo|mock|test[\s_-]*batch)/i.test(batch.reference.trim()) &&
    batch.purchasedUnits === 0
  ) {
    return true;
  }
  return false;
}

export interface BatchLifecycleEvaluationInput {
  status: string;
  batchItems: Array<{ quantityPurchased: number; quantityRemaining: number }>;
  allowReopen?: boolean;
}

export interface BatchLifecycleEvaluationResult {
  nextStatus: "ACTIVE" | "COMPLETED" | "ARCHIVED";
  shouldTransition: boolean;
  transitionType: "AUTO_COMPLETE" | "REOPEN" | "NONE";
  totalPurchased: number;
  totalRemaining: number;
  totalSold: number;
  sellThroughPct: number;
  reason?: string;
}

/**
 * Pure centralized completion-condition evaluator for batch lifecycle transitions.
 * - Zero-unit batches (batchItems.length === 0 or totalPurchased <= 0) never auto-complete.
 * - Active batches auto-complete strictly when totalPurchased > 0 and totalRemaining === 0 (and no negative lines).
 * - Completed batches never silently reopen unless allowReopen === true (e.g. voided sale or resalable return).
 */
export function evaluateBatchCompletionDecision(
  input: BatchLifecycleEvaluationInput
): BatchLifecycleEvaluationResult {
  const totalPurchased = input.batchItems.reduce(
    (sum, item) => sum + Math.max(0, Number(item.quantityPurchased || 0)),
    0
  );
  const totalRemaining = input.batchItems.reduce(
    (sum, item) => sum + Number(item.quantityRemaining || 0),
    0
  );
  const hasNegativeRemaining = input.batchItems.some(
    (item) => Number(item.quantityRemaining || 0) < 0
  );
  const totalSold = Math.max(0, totalPurchased - Math.max(0, totalRemaining));
  const sellThroughPct =
    totalPurchased > 0 ? Math.round((totalSold / totalPurchased) * 100) : 0;

  if (input.status === "ARCHIVED") {
    return {
      nextStatus: "ARCHIVED",
      shouldTransition: false,
      transitionType: "NONE",
      totalPurchased,
      totalRemaining,
      totalSold,
      sellThroughPct,
      reason: "Archived batches do not transition",
    };
  }

  if (
    input.status === "ACTIVE" &&
    input.batchItems.length > 0 &&
    totalPurchased > 0 &&
    !hasNegativeRemaining &&
    totalRemaining === 0
  ) {
    return {
      nextStatus: "COMPLETED",
      shouldTransition: true,
      transitionType: "AUTO_COMPLETE",
      totalPurchased,
      totalRemaining,
      totalSold,
      sellThroughPct,
      reason: "100% of purchased units accounted for and remaining sellable stock is 0",
    };
  }

  if (input.status === "COMPLETED" && totalRemaining > 0 && input.allowReopen === true) {
    return {
      nextStatus: "ACTIVE",
      shouldTransition: true,
      transitionType: "REOPEN",
      totalPurchased,
      totalRemaining,
      totalSold,
      sellThroughPct,
      reason: "Resalable inventory restored to completed batch under explicit reopen policy",
    };
  }

  const stableStatus =
    input.status === "COMPLETED" ? "COMPLETED" : "ACTIVE";
  return {
    nextStatus: stableStatus,
    shouldTransition: false,
    transitionType: "NONE",
    totalPurchased,
    totalRemaining,
    totalSold,
    sellThroughPct,
  };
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
    paymentCollectionReconciles: boolean;
    receivablesReconcile: boolean;
    productRevenueReconciles: boolean;
    productProfitReconciles: boolean;
    batchRevenueReconciles: boolean;
    inventoryReconciles: boolean;
  };
}

export interface CostCoverageMetrics {
  totalLines: number;
  positiveCostLineCount: number;
  confirmedZeroCostLineCount: number;
  unverifiedZeroCostLineCount: number;
  unverifiedZeroCostSalesCount: number;
  unverifiedZeroCostRevenuePesewas: number;
  unverifiedZeroCostRevenue: number;
  verifiedCostCoveragePercent: number;
  hasUnverifiedZeroCost: boolean;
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
  legacyUnrecordedUpfrontPesewas: number;
  cashRefundedPesewas: number;
  netCashCollectedPesewas: number;
  outstandingBalancesPesewas: number;
  cashCollected: number;
  legacyUnrecordedUpfront: number;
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
  paymentMethodBreakdown: PaymentMethodBreakdownMetric[];
  derivedSales: DerivedSaleFinancials[];
  products: ProductPerformanceMetric[];
  batches: BatchPerformanceMetric[];
  costCoverage: CostCoverageMetrics;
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
  let legacyUnrecordedUpfrontPesewas = 0;
  let cashRefundedPesewas = 0;
  let outstandingBalancesPesewas = 0;

  const paymentMethodAgg = new Map<
    string,
    { transactionCount: number; orderIds: Set<string>; amountPesewas: number }
  >();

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
  let positiveCostLineCount = 0;
  let confirmedZeroCostLineCount = 0;
  let unverifiedZeroCostLineCount = 0;
  let unverifiedZeroCostSalesCount = 0;
  let unverifiedZeroCostRevenuePesewas = 0;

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
    legacyUnrecordedUpfrontPesewas += ds.legacyUnrecordedUpfrontPesewas;
    cashRefundedPesewas += ds.cashRefundedPesewas;
    outstandingBalancesPesewas += ds.outstandingBalancePesewas;

    for (const rp of ds.recordedPayments) {
      if (rp.amountPesewas <= 0) continue;
      const pmKey = rp.paymentMethod.replace(/_/g, " ");
      const cur = paymentMethodAgg.get(pmKey) || {
        transactionCount: 0,
        orderIds: new Set<string>(),
        amountPesewas: 0,
      };
      cur.transactionCount += 1;
      cur.orderIds.add(ds.saleId);
      cur.amountPesewas += rp.amountPesewas;
      paymentMethodAgg.set(pmKey, cur);
    }

    if (ds.hasUnverifiedZeroCost) {
      unverifiedZeroCostSalesCount += 1;
      unverifiedZeroCostRevenuePesewas += ds.unverifiedZeroCostRevenuePesewas;
    }

    if (ds.lines.length === 0) {
      allSalesHaveLineItems = false;
      if (ds.grossCogsPesewas > 0) {
        positiveCostLineCount += 1;
      } else if (ds.netSalesPesewas > 0) {
        unverifiedZeroCostLineCount += 1;
      }
    }

    for (const line of ds.lines) {
      if (line.grossCogsPesewas > 0) {
        positiveCostLineCount += 1;
      } else if (line.isZeroCostConfirmed) {
        confirmedZeroCostLineCount += 1;
      } else if (line.hasUnverifiedZeroCost) {
        unverifiedZeroCostLineCount += 1;
      }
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

  const paymentMethodBreakdown: PaymentMethodBreakdownMetric[] = Array.from(
    paymentMethodAgg.entries()
  )
    .map(([method, v]) => ({
      method,
      transactionCount: v.transactionCount,
      orderCount: v.orderIds.size,
      amountPesewas: v.amountPesewas,
      amount: fromPesewas(v.amountPesewas),
      sharePercent:
        cashCollectedPesewas > 0
          ? Math.round((v.amountPesewas / cashCollectedPesewas) * 10000) / 100
          : 0,
    }))
    .sort((a, b) => b.amountPesewas - a.amountPesewas);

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
      const mov = meta?.inventoryMovements;
      const otherNet =
        mov !== undefined
          ? mov.damagedUnits +
            mov.lossUnits +
            mov.testerUnits +
            mov.adjustmentOutUnits -
            mov.adjustmentInUnits
          : meta?.otherMovementUnits ?? 0;
      const actualUnitsSold =
        mov !== undefined
          ? Math.max(0, mov.soldUnits - mov.resalableReturnUnits)
          : meta?.purchasedUnits !== undefined && meta?.remainingUnits !== undefined
          ? Math.max(0, meta.purchasedUnits - meta.remainingUnits - otherNet)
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

  // Reconciliation checks in exact integer pesewas (Spec Sections 7 & 11)
  const companyNetSalesMatches =
    netSalesPesewas === grossSalesPesewas - totalDiscountsPesewas - totalRefundsPesewas;
  const companyGrossProfitMatches = grossProfitPesewas === netSalesPesewas - netCogsPesewas;
  const companyNetProfitMatches =
    netProfitPesewas === grossProfitPesewas - operatingExpensesPesewas;

  const paymentBreakdownSumP = paymentMethodBreakdown.reduce(
    (s, pm) => s + pm.amountPesewas,
    0
  );
  const paymentCollectionReconciles = paymentBreakdownSumP === cashCollectedPesewas;

  const derivedOutstandingSumP = derivedSales.reduce(
    (s, ds) => s + ds.outstandingBalancePesewas,
    0
  );
  const receivablesReconcile = derivedOutstandingSumP === outstandingBalancesPesewas;

  const productNetRevSum = products.reduce((s, p) => s + p.netRevenuePesewas, 0);
  const productNetProfitSum = products.reduce((s, p) => s + p.netProfitPesewas, 0);
  const productRevenueReconciles = !allSalesHaveLineItems || productNetRevSum === netSalesPesewas;
  const productProfitReconciles = !allSalesHaveLineItems || productNetProfitSum === grossProfitPesewas;

  const batchNetSalesSum = batches.reduce((s, b) => s + b.netSalesPesewas, 0);
  const batchRevenueReconciles =
    !allSalesHaveLineItems || !allLineItemsHaveBatch || batchNetSalesSum === netSalesPesewas;

  let inventoryReconciles = true;
  const inventoryMismatches: string[] = [];
  for (const b of batches) {
    const meta = batchMetaMap.get(b.id);
    if (!meta || meta.purchasedUnits === undefined || meta.remainingUnits === undefined) {
      continue;
    }
    if (meta.inventoryMovements !== undefined) {
      const m = meta.inventoryMovements;
      const netSold = Math.max(0, m.soldUnits - m.resalableReturnUnits);
      const netOther =
        m.damagedUnits +
        m.lossUnits +
        m.testerUnits +
        m.adjustmentOutUnits -
        m.adjustmentInUnits;
      const expectedPurchased = netSold + b.remainingUnits + netOther;
      if (b.purchasedUnits !== expectedPurchased) {
        inventoryReconciles = false;
        inventoryMismatches.push(
          `Batch ${b.reference} inventory mismatch: purchased ${b.purchasedUnits} !== netSold ${netSold} + remaining ${b.remainingUnits} + otherMovements ${netOther}`
        );
      }
    } else if (meta.otherMovementUnits !== undefined) {
      const expectedPurchased = b.unitsSold + b.remainingUnits + meta.otherMovementUnits;
      if (b.purchasedUnits !== expectedPurchased) {
        inventoryReconciles = false;
        inventoryMismatches.push(
          `Batch ${b.reference} unit balance: purchased ${b.purchasedUnits} !== sold ${b.unitsSold} + remaining ${b.remainingUnits} + other ${meta.otherMovementUnits}`
        );
      }
    }
  }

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
  if (!paymentCollectionReconciles) {
    discrepancies.push(
      `Payment breakdown sum (${paymentBreakdownSumP}p) !== Actual cash collected (${cashCollectedPesewas}p)`
    );
  }
  if (!receivablesReconcile) {
    discrepancies.push(
      `Receivables mismatch: derived sum (${derivedOutstandingSumP}p) !== total (${outstandingBalancesPesewas}p)`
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
  for (const im of inventoryMismatches) {
    discrepancies.push(im);
  }

  const costEvaluatedLines =
    positiveCostLineCount + confirmedZeroCostLineCount + unverifiedZeroCostLineCount;
  const verifiedCostCoveragePercent =
    costEvaluatedLines > 0
      ? Math.round(((positiveCostLineCount + confirmedZeroCostLineCount) / costEvaluatedLines) * 10000) /
        100
      : 100;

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
    legacyUnrecordedUpfrontPesewas,
    cashRefundedPesewas,
    netCashCollectedPesewas,
    outstandingBalancesPesewas,
    cashCollected: fromPesewas(cashCollectedPesewas),
    legacyUnrecordedUpfront: fromPesewas(legacyUnrecordedUpfrontPesewas),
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
    paymentMethodBreakdown,
    derivedSales,
    products,
    batches,
    costCoverage: {
      totalLines: costEvaluatedLines,
      positiveCostLineCount,
      confirmedZeroCostLineCount,
      unverifiedZeroCostLineCount,
      unverifiedZeroCostSalesCount,
      unverifiedZeroCostRevenuePesewas,
      unverifiedZeroCostRevenue: fromPesewas(unverifiedZeroCostRevenuePesewas),
      verifiedCostCoveragePercent,
      hasUnverifiedZeroCost: unverifiedZeroCostLineCount > 0 || unverifiedZeroCostSalesCount > 0,
    },
    reconciliation: {
      allPassed: discrepancies.length === 0,
      discrepancies,
      checks: {
        companyNetSalesMatches,
        companyGrossProfitMatches,
        companyNetProfitMatches,
        paymentCollectionReconciles,
        receivablesReconcile,
        productRevenueReconciles,
        productProfitReconciles,
        batchRevenueReconciles,
        inventoryReconciles,
      },
    },
  };
}
