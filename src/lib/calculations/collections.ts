/**
 * AVENCIA 2.0 — COLLECTIONS & BANK DEPOSITS CALCULATION ENGINE
 *
 * Pure mathematical, deterministic integer-pesewa calculation functions for:
 * 1. Deriving actual customer payments collected (point-of-sale initial payments + subsequent debt payments).
 * 2. Avoiding double counting between initial sale payments and subsequent debt payments.
 * 3. Excluding voided, cancelled, and refunded sales and their associated transactions.
 * 4. Proportional attribution of every collected payment across its underlying SaleItem batches.
 * 5. Oldest-outstanding-first FIFO allocation of bank deposits (either scoped to a single batch or general).
 * 6. Period & batch-level aggregations (Collected, Deposited, Awaiting Deposit, Open Debt, Investment Recovery).
 * 7. Over-allocation prevention (deposit amount cannot exceed eligible unallocated collections).
 *
 * Zero `@/` runtime imports so Node's native test runner executes `.ts` directly.
 */

export const UNASSIGNED_BATCH_KEY = "__UNASSIGNED__";

type NumericLike =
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

function allocateOrderDiscountPesewas(
  orderDiscountPesewas: number,
  lines: Array<{ id: string; lineRevenuePesewas: number }>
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

function allocateAmountAcrossGroupsPesewas(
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

interface FinancialDebtPaymentInput {
  id: string;
  saleId?: string | null;
  amount: NumericLike;
  paymentMethod?: string;
  paymentDate?: string | Date | null;
  notes?: string | null;
  allocationBreakdown?: unknown;
}

interface RecordedPaymentTransaction {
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

function isDebtPaymentRecordReversed(dp: FinancialDebtPaymentInput): boolean {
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

function mergeRecordedSalePayments(params: {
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
      for (const entry of dp.allocationBreakdown as Array<{ saleId: string; amountApplied: NumericLike }>) {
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

    let matchingIdx = validSalePayments.findIndex(
      (sp, idx) => !usedForDedup.has(idx) && isExplicitlyLinkedPair(sp, dp)
    );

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

export interface RawSaleItemBatchInput {
  id: string;
  batchId?: string | null;
  batchReference?: string | null;
  quantity?: number;
  revenue: number;
}

export interface RawSaleRefundInput {
  id: string;
  refundDate: Date | string;
  cashRefunded: number;
  items?: Array<{
    saleItemId?: string;
    batchId?: string | null;
    refundAmount: number;
  }>;
}

export interface RawSaleRecord {
  id: string;
  saleDate: Date | string;
  totalAmount: number;
  discount?: number;
  amountPaid: number;
  balanceDue: number;
  paymentMethod: string;
  status: string; // "COMPLETED" | "PARTIAL" | "UNPAID" | "VOIDED" | "REFUNDED"
  customer?: { id: string; name: string } | null;
  saleItems?: RawSaleItemBatchInput[];
  salePayments?: FinancialSalePaymentInput[];
  refunds?: RawSaleRefundInput[];
  debtPayments?: Array<{
    id: string;
    amount: number;
    paymentDate: Date | string;
    paymentMethod: string;
    allocationBreakdown?: any;
    saleId?: string | null;
    notes?: string | null;
  }>;
}

export interface RawDebtPaymentRecord {
  id: string;
  amount: number;
  paymentDate: Date | string;
  paymentMethod: string;
  saleId?: string | null;
  sale?: { id: string; status: string } | null;
  customer?: { id: string; name: string } | null;
  allocationBreakdown?: Array<{
    saleId: string;
    amountApplied: number;
  }> | null;
  notes?: string | null;
}

export interface RawBatchRecord {
  id: string;
  reference: string;
  status: string;
  purchaseDate: Date | string;
  totalInvestment: number;
  notes?: string | null;
}

export interface CollectionBatchSlice {
  batchKey: string;
  batchId: string | null;
  amountPesewas: number;
  amount: number;
}

export interface CollectionItem {
  id: string;
  type: "SALE_INITIAL" | "DEBT_PAYMENT";
  amount: number;
  date: Date;
  paymentMethod: string;
  description: string;
  customerName: string;
  saleId?: string;
  debtPaymentId?: string;
  batchSlices?: CollectionBatchSlice[];
}

export interface ExistingAllocationRecord {
  id: string;
  depositId: string;
  batchId?: string | null;
  amount: number;
  collectionType: string;
  collectionId: string;
  collectionDate: Date | string;
}

export interface BankDepositRecord {
  id: string;
  batchId?: string | null;
  batchReference?: string | null;
  amount: number;
  depositDate: Date | string;
  reference?: string | null;
  notes?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt: Date | string;
}

export interface DailyCollectionBreakdown {
  dateKey: string; // YYYY-MM-DD
  dayLabel: string; // e.g. "Mon, Oct 19"
  totalCollected: number;
  totalDeposited: number;
  awaitingDeposit: number;
  cashAmount: number;
  momoAmount: number;
  otherAmount: number;
  transactionCount: number;
}

export interface PeriodSummary {
  periodKey: string;
  label: string;
  startDate: Date;
  endDate: Date;
  totalCollected: number;
  totalDeposited: number;
  depositsMadeInPeriod: number;
  awaitingDeposit: number;
}

export interface BatchCollectionSummary {
  batchKey: string;
  batchId: string | null;
  batchReference: string;
  batchStatus: string;
  purchaseDate: Date | string | null;
  totalInvestment: number;
  periodCollected: number;
  periodDeposited: number;
  periodDepositsMade: number;
  periodAwaitingDeposit: number;
  periodCashRefunded: number;
  periodNetCashFlow: number;
  allTimeCollected: number;
  allTimeDeposited: number;
  allTimeAwaitingDeposit: number;
  outstandingDebt: number;
  investmentRecoveredAmount: number;
  investmentRecoveryPct: number;
  remainingToRecover: number;
  reconciliationStatus: "RECONCILED" | "AWAITING_DEPOSIT" | "OPEN_DEBT" | "NO_ACTIVITY";
}

export interface CollectionsReportResult {
  selectedBatchId?: string | null;
  period: {
    quickRange?: string;
    startDate?: string;
    endDate?: string;
  };
  metrics: {
    totalCollected: number;
    cashRefunded?: number;
    netCashFlow?: number;
    legacyUpfrontReceipts?: number;
    totalDeposited: number;
    periodDepositsMade: number;
    allocatedToPriorPeriods: number;
    allTimeDeposited: number;
    allTimeCollected: number;
    awaitingDeposit: number;
    allTimeUnallocatedPool: number;
  };
  paymentMethodBreakdown: {
    cash: number;
    mobileMoney: number;
    bankTransfer: number;
    card: number;
    other: number;
  };
  dailyBreakdown: DailyCollectionBreakdown[];
  weeklySummaries: PeriodSummary[];
  monthlySummaries: PeriodSummary[];
  batchBreakdown: BatchCollectionSummary[];
  depositHistory: BankDepositRecord[];
}

/**
 * Helper to round to 2 decimal places to avoid floating-point errors.
 */
export function roundToTwoDecimals(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function roundToOneDecimal(num: number): number {
  return Math.round((num + Number.EPSILON) * 10) / 10;
}

/**
 * Computes deterministic integer-pesewa batch weights for a sale based on its net item revenues.
 */
export function computeSaleBatchWeightsPesewas(
  sale?: RawSaleRecord | null
): Array<{ id: string; weightPesewas: number }> {
  if (!sale || !Array.isArray(sale.saleItems) || sale.saleItems.length === 0) {
    const fallbackWeight = sale ? Math.max(1, toPesewas(sale.totalAmount)) : 1;
    return [{ id: UNASSIGNED_BATCH_KEY, weightPesewas: fallbackWeight }];
  }

  const lines = sale.saleItems.map((li, idx) => ({
    id: li.id || `line-${idx}`,
    batchKey: li.batchId && li.batchId.trim() ? li.batchId.trim() : UNASSIGNED_BATCH_KEY,
    lineRevenuePesewas: Math.max(0, toPesewas(li.revenue)),
  }));

  const discountAlloc = allocateOrderDiscountPesewas(
    Math.max(0, toPesewas(sale.discount || 0)),
    lines.map((l) => ({ id: l.id, lineRevenuePesewas: l.lineRevenuePesewas }))
  );

  const grouped = new Map<string, number>();
  for (const line of lines) {
    const netLineP = Math.max(0, line.lineRevenuePesewas - (discountAlloc.get(line.id) || 0));
    grouped.set(line.batchKey, (grouped.get(line.batchKey) || 0) + netLineP);
  }

  const entries = Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, weightPesewas]) => ({ id, weightPesewas }));

  const totalWeight = entries.reduce((sum, e) => sum + e.weightPesewas, 0);
  if (totalWeight <= 0) {
    return entries.map((e) => ({ id: e.id, weightPesewas: 1 }));
  }

  return entries.filter((e) => e.weightPesewas > 0);
}

function buildSlicesFromWeights(
  amountPesewas: number,
  weights: Array<{ id: string; weightPesewas: number }>
): CollectionBatchSlice[] {
  const cleanP = Math.max(0, Math.round(amountPesewas));
  if (cleanP <= 0) return [];

  const sortedWeights = [...weights].sort((a, b) => a.id.localeCompare(b.id));
  const allocMap = allocateAmountAcrossGroupsPesewas(cleanP, sortedWeights);

  const slices: CollectionBatchSlice[] = [];
  for (const w of sortedWeights) {
    const sliceP = allocMap.get(w.id) || 0;
    if (sliceP > 0) {
      slices.push({
        batchKey: w.id,
        batchId: w.id === UNASSIGNED_BATCH_KEY ? null : w.id,
        amountPesewas: sliceP,
        amount: fromPesewas(sliceP),
      });
    }
  }
  return slices;
}

function getEffectiveItemSlices(item: CollectionItem): CollectionBatchSlice[] {
  if (Array.isArray(item.batchSlices) && item.batchSlices.length > 0) {
    return item.batchSlices;
  }
  const amountP = Math.max(0, toPesewas(item.amount));
  if (amountP <= 0) return [];
  return [
    {
      batchKey: UNASSIGNED_BATCH_KEY,
      batchId: null,
      amountPesewas: amountP,
      amount: fromPesewas(amountP),
    },
  ];
}

/**
 * Extracts normalized, deduplicated collection events from raw sales and debt payments,
 * including proportional per-batch slices for every collection item.
 */
export function extractCollectionItems(
  sales: RawSaleRecord[],
  debtPayments: RawDebtPaymentRecord[]
): CollectionItem[] {
  const voidedSaleIds = new Set<string>();
  const saleById = new Map<string, RawSaleRecord>();
  sales.forEach((s) => {
    saleById.set(s.id, s);
    if (s.status === "VOIDED" || s.status === "REFUNDED") {
      voidedSaleIds.add(s.id);
    }
  });

  const debtAppliedPerSale: Record<string, number> = {};
  const effectiveDebtPaymentAmounts: Record<string, number> = {};

  const validDebtPayments = debtPayments.filter((dp) => {
    const rawAmt = roundToTwoDecimals(Number(dp.amount) || 0);
    if (rawAmt <= 0) return false;
    if (dp.notes && dp.notes.includes("[REVERSED")) return false;
    if (
      dp.allocationBreakdown &&
      !Array.isArray(dp.allocationBreakdown) &&
      (dp.allocationBreakdown as any).reversed === true
    ) {
      return false;
    }
    if (dp.saleId && voidedSaleIds.has(dp.saleId)) return false;
    if (dp.sale && (dp.sale.status === "VOIDED" || dp.sale.status === "REFUNDED")) return false;
    return true;
  });

  for (const dp of validDebtPayments) {
    const dpAmount = roundToTwoDecimals(Number(dp.amount) || 0);
    if (dpAmount <= 0) continue;

    if (Array.isArray(dp.allocationBreakdown) && dp.allocationBreakdown.length > 0) {
      let nonVoidedAllocatedSum = 0;
      for (const item of dp.allocationBreakdown) {
        if (item.saleId && !voidedSaleIds.has(item.saleId)) {
          const applied = roundToTwoDecimals(Number(item.amountApplied) || 0);
          debtAppliedPerSale[item.saleId] = roundToTwoDecimals(
            (debtAppliedPerSale[item.saleId] || 0) + applied
          );
          nonVoidedAllocatedSum = roundToTwoDecimals(nonVoidedAllocatedSum + applied);
        }
      }
      effectiveDebtPaymentAmounts[dp.id] = nonVoidedAllocatedSum;
    } else if (dp.saleId && !voidedSaleIds.has(dp.saleId)) {
      debtAppliedPerSale[dp.saleId] = roundToTwoDecimals(
        (debtAppliedPerSale[dp.saleId] || 0) + dpAmount
      );
      effectiveDebtPaymentAmounts[dp.id] = dpAmount;
    } else {
      effectiveDebtPaymentAmounts[dp.id] = dpAmount;
    }
  }

  const hasAnyExplicitSalePayments = sales.some((s) => s.salePayments !== undefined);
  const items: CollectionItem[] = [];

  if (hasAnyExplicitSalePayments) {
    for (const sale of sales) {
      if (sale.status === "VOIDED") continue;
      const saleWeights = computeSaleBatchWeightsPesewas(sale);
      const merged = mergeRecordedSalePayments({
        saleId: sale.id,
        salePayments: sale.salePayments,
        debtPayments: validDebtPayments,
      });

      for (const rp of merged) {
        const amt = fromPesewas(rp.amountPesewas);
        if (amt <= 0) continue;

        const isSalePayment = rp.source === "SALE_PAYMENT";
        const debtPaymentId = isSalePayment
          ? undefined
          : rp.id.replace(/^dp-/, "").replace(new RegExp(`-${sale.id}$`), "");

        items.push({
          id: isSalePayment ? rp.id : debtPaymentId!,
          type: isSalePayment ? "SALE_INITIAL" : "DEBT_PAYMENT",
          amount: amt,
          date: new Date(rp.paymentDate || sale.saleDate),
          paymentMethod: rp.paymentMethod || "CASH",
          description: isSalePayment
            ? `Sale #${sale.id.slice(-6)} payment`
            : `Debt settlement for Sale #${sale.id.slice(-6)}`,
          customerName: sale.customer?.name || "Direct Customer",
          saleId: sale.id,
          ...(debtPaymentId ? { debtPaymentId } : {}),
          batchSlices: buildSlicesFromWeights(rp.amountPesewas, saleWeights),
        });
      }
    }

    items.sort((a, b) => a.date.getTime() - b.date.getTime());
    return items;
  }

  // Legacy simplified fixture mode (when callers omit salePayments entirely)
  for (const sale of sales) {
    if (sale.status === "VOIDED" || sale.status === "REFUNDED") continue;

    const currentAmountPaid = roundToTwoDecimals(Number(sale.amountPaid) || 0);
    const appliedDebts = debtAppliedPerSale[sale.id] || 0;
    const initialPaid = roundToTwoDecimals(Math.max(0, currentAmountPaid - appliedDebts));

    if (initialPaid > 0) {
      const saleWeights = computeSaleBatchWeightsPesewas(sale);
      items.push({
        id: sale.id,
        type: "SALE_INITIAL",
        amount: initialPaid,
        date: new Date(sale.saleDate),
        paymentMethod: sale.paymentMethod || "CASH",
        description: `Sale #${sale.id.slice(-6)} upfront payment`,
        customerName: sale.customer?.name || "Direct Customer",
        saleId: sale.id,
        batchSlices: buildSlicesFromWeights(toPesewas(initialPaid), saleWeights),
      });
    }
  }

  for (const dp of validDebtPayments) {
    const dpAmount =
      effectiveDebtPaymentAmounts[dp.id] !== undefined
        ? effectiveDebtPaymentAmounts[dp.id]
        : roundToTwoDecimals(Number(dp.amount) || 0);
    if (dpAmount <= 0) continue;

    const dpPesewas = toPesewas(dpAmount);
    let slices: CollectionBatchSlice[];

    if (Array.isArray(dp.allocationBreakdown) && dp.allocationBreakdown.length > 0) {
      const combinedWeights = new Map<string, number>();
      for (const entry of dp.allocationBreakdown) {
        if (!entry.saleId || voidedSaleIds.has(entry.saleId)) continue;
        const appliedP = Math.max(0, toPesewas(entry.amountApplied));
        if (appliedP <= 0) continue;
        const linkedSale = saleById.get(entry.saleId);
        const saleSlices = buildSlicesFromWeights(appliedP, computeSaleBatchWeightsPesewas(linkedSale));
        for (const s of saleSlices) {
          combinedWeights.set(s.batchKey, (combinedWeights.get(s.batchKey) || 0) + s.amountPesewas);
        }
      }
      const weightsArr = Array.from(combinedWeights.entries()).map(([id, weightPesewas]) => ({
        id,
        weightPesewas,
      }));
      slices =
        weightsArr.length > 0
          ? buildSlicesFromWeights(dpPesewas, weightsArr)
          : buildSlicesFromWeights(dpPesewas, computeSaleBatchWeightsPesewas(null));
    } else {
      const linkedSale = dp.saleId ? saleById.get(dp.saleId) : undefined;
      slices = buildSlicesFromWeights(dpPesewas, computeSaleBatchWeightsPesewas(linkedSale));
    }

    items.push({
      id: dp.id,
      type: "DEBT_PAYMENT",
      amount: dpAmount,
      date: new Date(dp.paymentDate),
      paymentMethod: dp.paymentMethod || "CASH",
      description: dp.notes || `Debt payment from ${dp.customer?.name || "Customer"}`,
      customerName: dp.customer?.name || "Customer",
      saleId: dp.saleId || undefined,
      debtPaymentId: dp.id,
      batchSlices: slices,
    });
  }

  items.sort((a, b) => a.date.getTime() - b.date.getTime());
  return items;
}

function findMatchingItemIndices(
  collectionItems: CollectionItem[],
  alloc: ExistingAllocationRecord
): number[] {
  const exactMatches: number[] = [];
  for (let i = 0; i < collectionItems.length; i++) {
    const item = collectionItems[i];
    if (item.type === alloc.collectionType && item.id === alloc.collectionId) {
      exactMatches.push(i);
    }
  }
  if (exactMatches.length > 0) return exactMatches;

  // Legacy DB fallback: prior allocations may store sale.id or debtPayment.id
  const fallbackMatches: number[] = [];
  for (let i = 0; i < collectionItems.length; i++) {
    const item = collectionItems[i];
    if (alloc.collectionType === "SALE_INITIAL") {
      if (item.type === "SALE_INITIAL" && item.saleId === alloc.collectionId) {
        fallbackMatches.push(i);
      }
    } else if (alloc.collectionType === "DEBT_PAYMENT") {
      if (
        item.type === "DEBT_PAYMENT" &&
        (item.debtPaymentId === alloc.collectionId || item.id === alloc.collectionId)
      ) {
        fallbackMatches.push(i);
      }
    }
  }
  return fallbackMatches;
}

/**
 * Resolves all existing deposit allocations down to exact integer-pesewa (itemIndex, batchKey) slices.
 *
 * Step A: Legacy general allocations (`batchId == null`) are distributed proportionally across
 *         the matched collection item's batch slices first so historical reports never shift.
 * Step B: Explicit batch-scoped allocations (`batchId != null`) are applied directly to that
 *         batch's slice on the matched item.
 */
export function resolveSliceAllocationsPesewas(
  collectionItems: CollectionItem[],
  existingAllocations: ExistingAllocationRecord[]
): {
  sliceAllocatedPesewas: Map<string, number>;
  itemAllocatedPesewas: number[];
  totalAllocatedPesewas: number;
  unmatchedAllocatedPesewas: number;
} {
  const sliceAllocatedPesewas = new Map<string, number>();
  const itemAllocatedPesewas = collectionItems.map(() => 0);
  const effectiveSlicesPerItem = collectionItems.map((item) => getEffectiveItemSlices(item));
  let totalAllocatedPesewas = 0;
  let unmatchedAllocatedPesewas = 0;

  const getSliceKey = (itemIdx: number, batchKey: string) => `${itemIdx}:${batchKey}`;

  // Step A: Historical null-batch allocations
  const nullBatchItemTotals = collectionItems.map(() => 0);

  for (const alloc of existingAllocations) {
    if (alloc.batchId) continue;
    const allocP = Math.max(0, toPesewas(alloc.amount));
    if (allocP <= 0) continue;

    const candidateIndices = findMatchingItemIndices(collectionItems, alloc);
    if (candidateIndices.length === 0) {
      unmatchedAllocatedPesewas += allocP;
      continue;
    }

    const groups = candidateIndices
      .map((idx) => {
        const cap = Math.max(0, toPesewas(collectionItems[idx].amount) - nullBatchItemTotals[idx]);
        return { id: String(idx), weightPesewas: cap };
      })
      .filter((g) => g.weightPesewas > 0);

    if (groups.length === 0) continue;

    const maxAvailableAcrossCandidates = groups.reduce((s, g) => s + g.weightPesewas, 0);
    const applyP = Math.min(allocP, maxAvailableAcrossCandidates);
    const dist = allocateAmountAcrossGroupsPesewas(applyP, groups);

    for (const g of groups) {
      const idx = Number(g.id);
      const addP = dist.get(g.id) || 0;
      if (addP > 0) {
        nullBatchItemTotals[idx] += addP;
      }
    }
  }

  for (let i = 0; i < collectionItems.length; i++) {
    const itemNullP = nullBatchItemTotals[i];
    if (itemNullP <= 0) continue;
    const slices = effectiveSlicesPerItem[i];
    const groups = slices.map((s) => ({ id: s.batchKey, weightPesewas: s.amountPesewas }));
    const dist = allocateAmountAcrossGroupsPesewas(itemNullP, groups);

    for (const slice of slices) {
      const addP = Math.min(slice.amountPesewas, dist.get(slice.batchKey) || 0);
      if (addP > 0) {
        const key = getSliceKey(i, slice.batchKey);
        sliceAllocatedPesewas.set(key, (sliceAllocatedPesewas.get(key) || 0) + addP);
        itemAllocatedPesewas[i] += addP;
        totalAllocatedPesewas += addP;
      }
    }
  }

  // Step B: Explicit batch-scoped allocations
  for (const alloc of existingAllocations) {
    if (!alloc.batchId) continue;
    const allocP = Math.max(0, toPesewas(alloc.amount));
    if (allocP <= 0) continue;

    const targetBatchKey = alloc.batchId;
    const candidateIndices = findMatchingItemIndices(collectionItems, alloc);
    if (candidateIndices.length === 0) {
      unmatchedAllocatedPesewas += allocP;
      continue;
    }

    const groups: Array<{ id: string; weightPesewas: number }> = [];
    for (const idx of candidateIndices) {
      const slice = effectiveSlicesPerItem[idx].find((s) => s.batchKey === targetBatchKey);
      if (!slice) continue;
      const already = sliceAllocatedPesewas.get(getSliceKey(idx, targetBatchKey)) || 0;
      const remaining = Math.max(0, slice.amountPesewas - already);
      if (remaining > 0) {
        groups.push({ id: String(idx), weightPesewas: remaining });
      }
    }

    if (groups.length === 0) continue;

    const totalRemaining = groups.reduce((s, g) => s + g.weightPesewas, 0);
    const applyP = Math.min(allocP, totalRemaining);
    const dist = allocateAmountAcrossGroupsPesewas(applyP, groups);

    for (const g of groups) {
      const idx = Number(g.id);
      const addP = dist.get(g.id) || 0;
      if (addP > 0) {
        const key = getSliceKey(idx, targetBatchKey);
        sliceAllocatedPesewas.set(key, (sliceAllocatedPesewas.get(key) || 0) + addP);
        itemAllocatedPesewas[idx] += addP;
        totalAllocatedPesewas += addP;
      }
    }
  }

  return {
    sliceAllocatedPesewas,
    itemAllocatedPesewas,
    totalAllocatedPesewas,
    unmatchedAllocatedPesewas,
  };
}

/**
 * Calculates FIFO allocations for a new bank deposit.
 *
 * When `options.batchId` is provided, allocates strictly from that batch's
 * oldest unallocated collection slices and blocks deposits exceeding that batch's pool.
 */
export function calculateDepositAllocations(
  collectionItems: CollectionItem[],
  existingAllocations: ExistingAllocationRecord[],
  depositAmount: number,
  options?: { batchId?: string | null; batchLabel?: string | null }
): {
  success: boolean;
  error?: string;
  availablePool: number;
  newAllocations: Array<{
    collectionType: string;
    collectionId: string;
    collectionDate: Date;
    batchId: string | null;
    amount: number;
  }>;
} {
  const cleanDepositPesewas = toPesewas(depositAmount);
  const cleanDeposit = fromPesewas(cleanDepositPesewas);
  if (cleanDepositPesewas <= 0) {
    return {
      success: false,
      error: "Deposit amount must be greater than zero.",
      availablePool: 0,
      newAllocations: [],
    };
  }

  // Sort items chronologically oldest first (preserving deterministic order)
  const sortedItems = [...collectionItems].sort((a, b) => a.date.getTime() - b.date.getTime());
  const { sliceAllocatedPesewas } = resolveSliceAllocationsPesewas(sortedItems, existingAllocations);

  const targetBatchKey =
    options?.batchId && options.batchId.trim() ? options.batchId.trim() : null;

  let totalAvailablePoolPesewas = 0;
  const candidateSlices: Array<{
    item: CollectionItem;
    slice: CollectionBatchSlice;
    unallocatedPesewas: number;
  }> = [];

  for (let i = 0; i < sortedItems.length; i++) {
    const item = sortedItems[i];
    const slices = [...getEffectiveItemSlices(item)].sort((a, b) =>
      a.batchKey.localeCompare(b.batchKey)
    );

    for (const slice of slices) {
      if (targetBatchKey && slice.batchKey !== targetBatchKey) {
        continue;
      }
      const alreadyP = sliceAllocatedPesewas.get(`${i}:${slice.batchKey}`) || 0;
      const unallocatedP = Math.max(0, slice.amountPesewas - alreadyP);
      if (unallocatedP > 0) {
        candidateSlices.push({ item, slice, unallocatedPesewas: unallocatedP });
        totalAvailablePoolPesewas += unallocatedP;
      }
    }
  }

  const totalAvailablePool = fromPesewas(totalAvailablePoolPesewas);

  if (cleanDepositPesewas > totalAvailablePoolPesewas) {
    const scopeSuffix = options?.batchLabel ? ` for ${options.batchLabel}` : "";
    return {
      success: false,
      error: `Deposit amount (GH₵${cleanDeposit.toFixed(
        2
      )}) exceeds eligible unallocated collections${scopeSuffix} (GH₵${totalAvailablePool.toFixed(
        2
      )}). You cannot mark more funds as deposited than the amount actually collected.`,
      availablePool: totalAvailablePool,
      newAllocations: [],
    };
  }

  let remainingPesewas = cleanDepositPesewas;
  const newAllocations: Array<{
    collectionType: string;
    collectionId: string;
    collectionDate: Date;
    batchId: string | null;
    amount: number;
  }> = [];

  for (const { item, slice, unallocatedPesewas } of candidateSlices) {
    if (remainingPesewas <= 0) break;

    const applyPesewas = Math.min(remainingPesewas, unallocatedPesewas);
    if (applyPesewas > 0) {
      newAllocations.push({
        collectionType: item.type,
        collectionId: item.id,
        collectionDate: item.date,
        batchId: slice.batchId,
        amount: fromPesewas(applyPesewas),
      });

      remainingPesewas -= applyPesewas;
    }
  }

  return {
    success: true,
    availablePool: totalAvailablePool,
    newAllocations,
  };
}

function isDateWithinPeriod(dateVal: Date | string, startDate?: Date, endDate?: Date): boolean {
  if (!startDate && !endDate) return true;
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return false;

  const localEquiv = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0, 0);

  const inRaw = (!startDate || d >= startDate) && (!endDate || d <= endDate);
  const inLocalEquiv =
    (!startDate || localEquiv >= startDate) && (!endDate || localEquiv <= endDate);

  return inRaw || inLocalEquiv;
}

function computeRefundBatchSharesPesewas(
  sale: RawSaleRecord,
  refund: RawSaleRefundInput
): Map<string, number> {
  const cashRefundedP = Math.max(0, toPesewas(refund.cashRefunded));
  const out = new Map<string, number>();
  if (cashRefundedP <= 0) return out;

  if (Array.isArray(refund.items) && refund.items.length > 0) {
    const saleItemBatchMap = new Map<string, string>();
    for (const si of sale.saleItems || []) {
      if (si.id) {
        saleItemBatchMap.set(
          si.id,
          si.batchId && si.batchId.trim() ? si.batchId.trim() : UNASSIGNED_BATCH_KEY
        );
      }
    }

    const grouped = new Map<string, number>();
    for (const ri of refund.items) {
      const bKey =
        (ri.batchId && ri.batchId.trim()) ||
        (ri.saleItemId ? saleItemBatchMap.get(ri.saleItemId) : undefined) ||
        UNASSIGNED_BATCH_KEY;
      const amtP = Math.max(0, toPesewas(ri.refundAmount));
      grouped.set(bKey, (grouped.get(bKey) || 0) + amtP);
    }

    const weights = Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, weightPesewas]) => ({ id, weightPesewas }));

    return allocateAmountAcrossGroupsPesewas(cashRefundedP, weights);
  }

  return allocateAmountAcrossGroupsPesewas(cashRefundedP, computeSaleBatchWeightsPesewas(sale));
}

/**
 * Builds the comprehensive Weekly Collections & Bank Deposits report,
 * including per-batch breakdowns and optional single-batch scoping.
 */
export function buildCollectionsReport(params: {
  collectionItems: CollectionItem[];
  allocations: ExistingAllocationRecord[];
  deposits: BankDepositRecord[];
  batches?: RawBatchRecord[];
  sales?: RawSaleRecord[];
  filterBatchId?: string | null;
  refundOutflows?: Array<{ date: Date | string; amount: number }>;
  legacyUpfrontReceipts?: number;
  startDate?: Date;
  endDate?: Date;
  quickRange?: string;
}): CollectionsReportResult {
  const {
    collectionItems,
    allocations,
    deposits,
    batches = [],
    sales = [],
    filterBatchId = null,
    refundOutflows = [],
    legacyUpfrontReceipts = 0,
    startDate,
    endDate,
    quickRange,
  } = params;

  const { sliceAllocatedPesewas, itemAllocatedPesewas } = resolveSliceAllocationsPesewas(
    collectionItems,
    allocations
  );

  // 1. Build Batch Breakdown across all batches and any unassigned activity
  const batchMetaMap = new Map<string, RawBatchRecord>();
  for (const b of batches) {
    batchMetaMap.set(b.id, b);
  }

  type BatchAccumulator = {
    batchKey: string;
    batchId: string | null;
    batchReference: string;
    batchStatus: string;
    purchaseDate: Date | string | null;
    totalInvestment: number;
    periodCollectedP: number;
    periodDepositedP: number;
    periodDepositsMadeP: number;
    periodCashRefundedP: number;
    allTimeCollectedP: number;
    allTimeDepositedP: number;
    allTimeCashRefundedP: number;
    outstandingDebtP: number;
    explicitDepositsAllTimeP: number;
  };

  const batchAccMap = new Map<string, BatchAccumulator>();

  const ensureBatchAcc = (batchKey: string): BatchAccumulator => {
    const existing = batchAccMap.get(batchKey);
    if (existing) return existing;

    if (batchKey === UNASSIGNED_BATCH_KEY) {
      const acc: BatchAccumulator = {
        batchKey,
        batchId: null,
        batchReference: "General / Unassigned",
        batchStatus: "LEGACY",
        purchaseDate: null,
        totalInvestment: 0,
        periodCollectedP: 0,
        periodDepositedP: 0,
        periodDepositsMadeP: 0,
        periodCashRefundedP: 0,
        allTimeCollectedP: 0,
        allTimeDepositedP: 0,
        allTimeCashRefundedP: 0,
        outstandingDebtP: 0,
        explicitDepositsAllTimeP: 0,
      };
      batchAccMap.set(batchKey, acc);
      return acc;
    }

    const meta = batchMetaMap.get(batchKey);
    const acc: BatchAccumulator = {
      batchKey,
      batchId: batchKey,
      batchReference: meta?.reference || `Batch #${batchKey.slice(-6)}`,
      batchStatus: meta?.status || "ACTIVE",
      purchaseDate: meta?.purchaseDate || null,
      totalInvestment: roundToTwoDecimals(Number(meta?.totalInvestment || 0)),
      periodCollectedP: 0,
      periodDepositedP: 0,
      periodDepositsMadeP: 0,
      periodCashRefundedP: 0,
      allTimeCollectedP: 0,
      allTimeDepositedP: 0,
      allTimeCashRefundedP: 0,
      outstandingDebtP: 0,
      explicitDepositsAllTimeP: 0,
    };
    batchAccMap.set(batchKey, acc);
    return acc;
  };

  for (const b of batches) {
    ensureBatchAcc(b.id);
  }

  for (let i = 0; i < collectionItems.length; i++) {
    const item = collectionItems[i];
    const inPeriod = (!startDate || item.date >= startDate) && (!endDate || item.date <= endDate);
    const slices = getEffectiveItemSlices(item);

    for (const slice of slices) {
      const acc = ensureBatchAcc(slice.batchKey);
      const allocP = sliceAllocatedPesewas.get(`${i}:${slice.batchKey}`) || 0;

      acc.allTimeCollectedP += slice.amountPesewas;
      acc.allTimeDepositedP += allocP;
      if (inPeriod) {
        acc.periodCollectedP += slice.amountPesewas;
        acc.periodDepositedP += allocP;
      }
    }
  }

  // Attribute explicit batch deposits (deposits with batchId)
  for (const dep of deposits) {
    if (!dep.batchId) continue;
    const acc = ensureBatchAcc(dep.batchId);
    const depP = Math.max(0, toPesewas(dep.amount));
    acc.explicitDepositsAllTimeP += depP;
    if (isDateWithinPeriod(dep.depositDate, startDate, endDate)) {
      acc.periodDepositsMadeP += depP;
    }
  }

  // Attribute outstanding debt & cash refunds per batch from raw sales
  const batchPeriodRefundsP = new Map<string, number>();
  for (const sale of sales) {
    if (sale.status === "VOIDED") continue;

    if (sale.status !== "REFUNDED") {
      const debtP = Math.max(0, toPesewas(sale.balanceDue));
      if (debtP > 0) {
        const debtAlloc = allocateAmountAcrossGroupsPesewas(
          debtP,
          computeSaleBatchWeightsPesewas(sale)
        );
        for (const [bKey, amtP] of debtAlloc.entries()) {
          if (amtP > 0) {
            ensureBatchAcc(bKey).outstandingDebtP += amtP;
          }
        }
      }
    }

    for (const refund of sale.refunds || []) {
      const cashRefundedP = Math.max(0, toPesewas(refund.cashRefunded));
      if (cashRefundedP <= 0) continue;
      const inRefundPeriod = isDateWithinPeriod(refund.refundDate, startDate, endDate);
      const shares = computeRefundBatchSharesPesewas(sale, refund);
      for (const [bKey, shareP] of shares.entries()) {
        if (shareP <= 0) continue;
        const acc = ensureBatchAcc(bKey);
        acc.allTimeCashRefundedP += shareP;
        if (inRefundPeriod) {
          acc.periodCashRefundedP += shareP;
          batchPeriodRefundsP.set(bKey, (batchPeriodRefundsP.get(bKey) || 0) + shareP);
        }
      }
    }
  }

  const batchBreakdown: BatchCollectionSummary[] = Array.from(batchAccMap.values())
    .filter((acc) => {
      if (acc.batchKey !== UNASSIGNED_BATCH_KEY) return true;
      return (
        acc.allTimeCollectedP > 0 ||
        acc.allTimeDepositedP > 0 ||
        acc.outstandingDebtP > 0
      );
    })
    .map((acc) => {
      const allTimeCollected = fromPesewas(acc.allTimeCollectedP);
      const allTimeDeposited = fromPesewas(acc.allTimeDepositedP);
      const allTimeAwaitingDeposit = fromPesewas(
        Math.max(0, acc.allTimeCollectedP - acc.allTimeDepositedP)
      );
      const periodCollected = fromPesewas(acc.periodCollectedP);
      const periodDeposited = fromPesewas(acc.periodDepositedP);
      const periodDepositsMade = fromPesewas(acc.periodDepositsMadeP);
      const periodAwaitingDeposit = fromPesewas(
        Math.max(0, acc.periodCollectedP - acc.periodDepositedP)
      );
      const periodCashRefunded = fromPesewas(acc.periodCashRefundedP);
      const periodNetCashFlow = fromPesewas(
        Math.max(0, acc.periodCollectedP - acc.periodCashRefundedP)
      );
      const outstandingDebt = fromPesewas(acc.outstandingDebtP);

      const netAllTimeCollectedP = Math.max(0, acc.allTimeCollectedP - acc.allTimeCashRefundedP);
      const investmentP = Math.max(0, toPesewas(acc.totalInvestment));
      const recoveredP = investmentP > 0 ? Math.min(investmentP, netAllTimeCollectedP) : 0;
      const recoveryPct =
        investmentP > 0
          ? roundToOneDecimal(Math.min(100, (netAllTimeCollectedP / investmentP) * 100))
          : 0;
      const remainingToRecover = fromPesewas(Math.max(0, investmentP - netAllTimeCollectedP));

      let reconciliationStatus: BatchCollectionSummary["reconciliationStatus"] = "NO_ACTIVITY";
      if (allTimeAwaitingDeposit > 0) {
        reconciliationStatus = "AWAITING_DEPOSIT";
      } else if (outstandingDebt > 0) {
        reconciliationStatus = "OPEN_DEBT";
      } else if (allTimeCollected > 0 || acc.totalInvestment > 0) {
        reconciliationStatus = "RECONCILED";
      }

      return {
        batchKey: acc.batchKey,
        batchId: acc.batchId,
        batchReference: acc.batchReference,
        batchStatus: acc.batchStatus,
        purchaseDate: acc.purchaseDate,
        totalInvestment: acc.totalInvestment,
        periodCollected,
        periodDeposited,
        periodDepositsMade,
        periodAwaitingDeposit,
        periodCashRefunded,
        periodNetCashFlow,
        allTimeCollected,
        allTimeDeposited,
        allTimeAwaitingDeposit,
        outstandingDebt,
        investmentRecoveredAmount: fromPesewas(recoveredP),
        investmentRecoveryPct: recoveryPct,
        remainingToRecover,
        reconciliationStatus,
      };
    })
    .sort((a, b) => {
      if (a.batchKey === UNASSIGNED_BATCH_KEY) return 1;
      if (b.batchKey === UNASSIGNED_BATCH_KEY) return -1;
      const tA = a.purchaseDate ? new Date(a.purchaseDate).getTime() : 0;
      const tB = b.purchaseDate ? new Date(b.purchaseDate).getTime() : 0;
      return tB - tA;
    });

  // 2. Scope collection items, allocations, deposits & refunds if `filterBatchId` is active
  const activeFilterKey =
    filterBatchId && filterBatchId.trim() ? filterBatchId.trim() : null;

  let scopedItems: CollectionItem[];
  let scopedItemAllocatedPesewas: number[];
  let scopedDeposits: BankDepositRecord[];

  if (activeFilterKey) {
    scopedItems = [];
    scopedItemAllocatedPesewas = [];
    for (let i = 0; i < collectionItems.length; i++) {
      const item = collectionItems[i];
      const matchingSlice = getEffectiveItemSlices(item).find(
        (s) => s.batchKey === activeFilterKey
      );
      if (!matchingSlice || matchingSlice.amountPesewas <= 0) continue;
      const allocP = sliceAllocatedPesewas.get(`${i}:${activeFilterKey}`) || 0;
      scopedItems.push({
        ...item,
        amount: matchingSlice.amount,
        batchSlices: [matchingSlice],
      });
      scopedItemAllocatedPesewas.push(allocP);
    }
    scopedDeposits = deposits.filter((d) =>
      activeFilterKey === UNASSIGNED_BATCH_KEY ? !d.batchId : d.batchId === activeFilterKey
    );
  } else {
    scopedItems = collectionItems;
    scopedItemAllocatedPesewas = itemAllocatedPesewas;
    scopedDeposits = deposits;
  }

  // 3. Calculate All-Time Available / Unallocated Collections Pool (within scope)
  let allTimeCollectedP = 0;
  let allTimeAllocatedP = 0;
  for (let i = 0; i < scopedItems.length; i++) {
    allTimeCollectedP += toPesewas(scopedItems[i].amount);
    allTimeAllocatedP += scopedItemAllocatedPesewas[i] || 0;
  }

  let totalDepositsRecordedAllTimeP = 0;
  let periodDepositsMadeP = 0;
  for (const dep of scopedDeposits) {
    const depP = Math.max(0, toPesewas(dep.amount));
    totalDepositsRecordedAllTimeP += depP;
    if (isDateWithinPeriod(dep.depositDate, startDate, endDate)) {
      periodDepositsMadeP += depP;
    }
  }

  const allTimeCollected = fromPesewas(allTimeCollectedP);
  const allTimeDeposited = fromPesewas(
    activeFilterKey
      ? allTimeAllocatedP
      : Math.max(allTimeAllocatedP, totalDepositsRecordedAllTimeP)
  );
  const allTimeUnallocatedPool = fromPesewas(
    Math.max(0, allTimeCollectedP - toPesewas(allTimeDeposited))
  );

  // 4. Filter items in the requested period and aggregate daily & payment method breakdowns
  let totalCollectedP = 0;
  let totalDepositedP = 0;

  const paymentMethodBreakdown = {
    cash: 0,
    mobileMoney: 0,
    bankTransfer: 0,
    card: 0,
    other: 0,
  };

  const dailyMap: Record<
    string,
    {
      dateKey: string;
      dayLabel: string;
      totalCollectedP: number;
      totalDepositedP: number;
      cashAmountP: number;
      momoAmountP: number;
      otherAmountP: number;
      transactionCount: number;
    }
  > = {};

  for (let i = 0; i < scopedItems.length; i++) {
    const item = scopedItems[i];
    if (startDate && item.date < startDate) continue;
    if (endDate && item.date > endDate) continue;

    const itemP = toPesewas(item.amount);
    const itemDepositedP = scopedItemAllocatedPesewas[i] || 0;

    totalCollectedP += itemP;
    totalDepositedP += itemDepositedP;

    const m = (item.paymentMethod || "").toUpperCase();
    if (m === "CASH") {
      paymentMethodBreakdown.cash = fromPesewas(toPesewas(paymentMethodBreakdown.cash) + itemP);
    } else if (m === "MOBILE_MONEY" || m === "MOMO") {
      paymentMethodBreakdown.mobileMoney = fromPesewas(
        toPesewas(paymentMethodBreakdown.mobileMoney) + itemP
      );
    } else if (m === "BANK_TRANSFER" || m === "BANK") {
      paymentMethodBreakdown.bankTransfer = fromPesewas(
        toPesewas(paymentMethodBreakdown.bankTransfer) + itemP
      );
    } else if (m === "CARD") {
      paymentMethodBreakdown.card = fromPesewas(toPesewas(paymentMethodBreakdown.card) + itemP);
    } else {
      paymentMethodBreakdown.other = fromPesewas(toPesewas(paymentMethodBreakdown.other) + itemP);
    }

    const year = item.date.getFullYear();
    const month = String(item.date.getMonth() + 1).padStart(2, "0");
    const day = String(item.date.getDate()).padStart(2, "0");
    const dateKey = `${year}-${month}-${day}`;

    if (!dailyMap[dateKey]) {
      const dayLabel = item.date.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
      dailyMap[dateKey] = {
        dateKey,
        dayLabel,
        totalCollectedP: 0,
        totalDepositedP: 0,
        cashAmountP: 0,
        momoAmountP: 0,
        otherAmountP: 0,
        transactionCount: 0,
      };
    }

    const d = dailyMap[dateKey];
    d.totalCollectedP += itemP;
    d.totalDepositedP += itemDepositedP;
    d.transactionCount += 1;

    if (m === "CASH") {
      d.cashAmountP += itemP;
    } else if (m === "MOBILE_MONEY" || m === "MOMO") {
      d.momoAmountP += itemP;
    } else {
      d.otherAmountP += itemP;
    }
  }

  const dailyBreakdown: DailyCollectionBreakdown[] = Object.values(dailyMap)
    .map((d) => ({
      dateKey: d.dateKey,
      dayLabel: d.dayLabel,
      totalCollected: fromPesewas(d.totalCollectedP),
      totalDeposited: fromPesewas(d.totalDepositedP),
      awaitingDeposit: fromPesewas(Math.max(0, d.totalCollectedP - d.totalDepositedP)),
      cashAmount: fromPesewas(d.cashAmountP),
      momoAmount: fromPesewas(d.momoAmountP),
      otherAmount: fromPesewas(d.otherAmountP),
      transactionCount: d.transactionCount,
    }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const totalCollected = fromPesewas(totalCollectedP);
  const totalDeposited = fromPesewas(totalDepositedP);
  const periodDepositsMade = fromPesewas(periodDepositsMadeP);
  const awaitingDeposit = fromPesewas(Math.max(0, totalCollectedP - totalDepositedP));
  const allocatedToPriorPeriods = fromPesewas(Math.max(0, periodDepositsMadeP - totalDepositedP));

  // 5. Calculate Cash Refund Outflows in Period
  let periodCashRefundedP = 0;
  if (activeFilterKey) {
    periodCashRefundedP = batchPeriodRefundsP.get(activeFilterKey) || 0;
  } else {
    for (const ro of refundOutflows) {
      if (isDateWithinPeriod(ro.date, startDate, endDate)) {
        periodCashRefundedP += Math.max(0, toPesewas(ro.amount));
      }
    }
  }
  const periodCashRefunded = fromPesewas(periodCashRefundedP);
  const netCashFlow = fromPesewas(Math.max(0, totalCollectedP - periodCashRefundedP));

  // 6. Compute Weekly & Monthly Summaries (scoped to activeFilterKey if set)
  const weeklySummaries = generateWeeklySummaries(
    scopedItems,
    scopedItemAllocatedPesewas,
    scopedDeposits
  );
  const monthlySummaries = generateMonthlySummaries(
    scopedItems,
    scopedItemAllocatedPesewas,
    scopedDeposits
  );

  return {
    selectedBatchId: activeFilterKey,
    period: {
      quickRange,
      startDate: startDate ? startDate.toISOString() : undefined,
      endDate: endDate ? endDate.toISOString() : undefined,
    },
    metrics: {
      totalCollected,
      cashRefunded: periodCashRefunded,
      netCashFlow,
      legacyUpfrontReceipts: activeFilterKey ? 0 : roundToTwoDecimals(legacyUpfrontReceipts),
      totalDeposited,
      periodDepositsMade,
      allocatedToPriorPeriods,
      allTimeDeposited,
      allTimeCollected,
      awaitingDeposit,
      allTimeUnallocatedPool,
    },
    paymentMethodBreakdown,
    dailyBreakdown,
    weeklySummaries,
    monthlySummaries,
    batchBreakdown,
    depositHistory: [...scopedDeposits].sort(
      (a, b) => new Date(b.depositDate).getTime() - new Date(a.depositDate).getTime()
    ),
  };
}

function generateWeeklySummaries(
  collectionItems: CollectionItem[],
  itemAllocatedPesewas: number[],
  deposits: BankDepositRecord[] = []
): PeriodSummary[] {
  const weeks: PeriodSummary[] = [];
  const now = new Date();

  for (let w = 0; w < 4; w++) {
    const dayOfWeek = now.getDay();
    const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek - w * 7;
    const startOfWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + diffToMonday,
      0,
      0,
      0,
      0
    );
    const endOfWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + diffToMonday + 6,
      23,
      59,
      59,
      999
    );

    let collectedP = 0;
    let depositedP = 0;
    let depositsMadeInPeriodP = 0;

    for (let i = 0; i < collectionItems.length; i++) {
      const item = collectionItems[i];
      if (item.date >= startOfWeek && item.date <= endOfWeek) {
        collectedP += toPesewas(item.amount);
        depositedP += itemAllocatedPesewas[i] || 0;
      }
    }

    for (const dep of deposits) {
      if (isDateWithinPeriod(dep.depositDate, startOfWeek, endOfWeek)) {
        depositsMadeInPeriodP += Math.max(0, toPesewas(dep.amount));
      }
    }

    const startStr = startOfWeek.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const endStr = endOfWeek.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const label =
      w === 0
        ? `This Week (${startStr} – ${endStr})`
        : w === 1
        ? `Last Week (${startStr} – ${endStr})`
        : `${startStr} – ${endStr}`;

    weeks.push({
      periodKey: `week-${w}`,
      label,
      startDate: startOfWeek,
      endDate: endOfWeek,
      totalCollected: fromPesewas(collectedP),
      totalDeposited: fromPesewas(depositedP),
      depositsMadeInPeriod: fromPesewas(depositsMadeInPeriodP),
      awaitingDeposit: fromPesewas(Math.max(0, collectedP - depositedP)),
    });
  }

  return weeks;
}

function generateMonthlySummaries(
  collectionItems: CollectionItem[],
  itemAllocatedPesewas: number[],
  deposits: BankDepositRecord[] = []
): PeriodSummary[] {
  const months: PeriodSummary[] = [];
  const now = new Date();

  for (let m = 0; m < 6; m++) {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth() - m, 1, 0, 0, 0, 0);
    const endOfMonth = new Date(
      now.getFullYear(),
      now.getMonth() - m + 1,
      0,
      23,
      59,
      59,
      999
    );

    let collectedP = 0;
    let depositedP = 0;
    let depositsMadeInPeriodP = 0;

    for (let i = 0; i < collectionItems.length; i++) {
      const item = collectionItems[i];
      if (item.date >= startOfMonth && item.date <= endOfMonth) {
        collectedP += toPesewas(item.amount);
        depositedP += itemAllocatedPesewas[i] || 0;
      }
    }

    for (const dep of deposits) {
      if (isDateWithinPeriod(dep.depositDate, startOfMonth, endOfMonth)) {
        depositsMadeInPeriodP += Math.max(0, toPesewas(dep.amount));
      }
    }

    const label = startOfMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    months.push({
      periodKey: `month-${m}`,
      label,
      startDate: startOfMonth,
      endDate: endOfMonth,
      totalCollected: fromPesewas(collectedP),
      totalDeposited: fromPesewas(depositedP),
      depositsMadeInPeriod: fromPesewas(depositsMadeInPeriodP),
      awaitingDeposit: fromPesewas(Math.max(0, collectedP - depositedP)),
    });
  }

  return months;
}
