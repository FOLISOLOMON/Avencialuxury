/**
 * Avencia Luxury — Pure Customer Credit, FIFO Lot & BigInt Refund Allocation Core
 * Zero Prisma / DOM / cross-file runtime imports so Node native test runner imports directly.
 */

export type CreditTenderType =
  | "CASH"
  | "MOBILE_MONEY"
  | "BANK_TRANSFER"
  | "CARD"
  | "OTHER"
  | "STORE_CREDIT";

export const TENDER_TIE_BREAK_ORDER: readonly CreditTenderType[] = [
  "CASH",
  "MOBILE_MONEY",
  "BANK_TRANSFER",
  "CARD",
  "OTHER",
  "STORE_CREDIT",
] as const;

export const RESERVATION_HOLD_HOURS = 48;
export const RETURN_GRACE_WINDOW_DAYS = 14;

export function toBigIntPesewas(value: unknown): bigint {
  if (value === null || value === undefined) return BigInt(0);
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return BigInt(0);
    return BigInt(Math.round(value * 100));
  }
  if (typeof value === "object" && value !== null) {
    const obj = value as { toNumber?: () => number; toString?: () => string };
    if (typeof obj.toNumber === "function") {
      const n = obj.toNumber();
      return Number.isFinite(n) ? BigInt(Math.round(n * 100)) : BigInt(0);
    }
    const parsed = parseFloat(String(value));
    return Number.isFinite(parsed) ? BigInt(Math.round(parsed * 100)) : BigInt(0);
  }
  const parsed = parseFloat(String(value));
  return Number.isFinite(parsed) ? BigInt(Math.round(parsed * 100)) : BigInt(0);
}

export function bigIntPesewasToNumber(pesewas: bigint): number {
  return Number(pesewas) / 100;
}

export interface CreditLotCandidate {
  id: string;
  type: string;
  remainingPesewas: bigint;
  expiresAt: Date | null;
  createdAt: Date;
  rootSourceEntryId?: string | null;
  rootOrigin?: string | null;
}

export interface FifoLotConsumption {
  sourceEntryId: string;
  amountPesewas: bigint;
  remainingAfterPesewas: bigint;
  expiresAt: Date | null;
  rootSourceEntryId: string;
  rootOrigin: string;
}

/**
 * Selects eligible non-expired credit lots in strict FIFO order:
 * expiresAt ASC NULLS LAST -> createdAt ASC -> id ASC.
 * Ensures soonest-expiring credits are consumed first and non-expiring refund credits last.
 */
export function selectFifoCreditLots(
  lots: CreditLotCandidate[],
  requestedPesewas: bigint,
  now: Date = new Date()
): {
  allocations: FifoLotConsumption[];
  totalAllocatedPesewas: bigint;
  shortfallPesewas: bigint;
} {
  if (requestedPesewas <= BigInt(0)) {
    return {
      allocations: [],
      totalAllocatedPesewas: BigInt(0),
      shortfallPesewas: BigInt(0),
    };
  }

  const eligible = lots
    .filter((l) => {
      if (l.type !== "REFERRAL_REWARD" && l.type !== "REFUND_ISSUANCE" && l.type !== "REVERSAL") {
        return false;
      }
      if (l.remainingPesewas <= BigInt(0)) return false;
      if (l.expiresAt && l.expiresAt.getTime() <= now.getTime()) return false;
      return true;
    })
    .sort((a, b) => {
      const aHasExp = a.expiresAt !== null && a.expiresAt !== undefined;
      const bHasExp = b.expiresAt !== null && b.expiresAt !== undefined;
      if (aHasExp && bHasExp) {
        const diff = a.expiresAt!.getTime() - b.expiresAt!.getTime();
        if (diff !== 0) return diff;
      } else if (aHasExp !== bHasExp) {
        return aHasExp ? -1 : 1; // Expiring lots first, non-expiring last
      }
      const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
      if (createdDiff !== 0) return createdDiff;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  let remaining = requestedPesewas;
  const allocations: FifoLotConsumption[] = [];

  for (const lot of eligible) {
    if (remaining <= BigInt(0)) break;
    const take = lot.remainingPesewas < remaining ? lot.remainingPesewas : remaining;
    if (take <= BigInt(0)) continue;
    allocations.push({
      sourceEntryId: lot.id,
      amountPesewas: take,
      remainingAfterPesewas: lot.remainingPesewas - take,
      expiresAt: lot.expiresAt,
      rootSourceEntryId: lot.rootSourceEntryId || lot.id,
      rootOrigin: lot.rootOrigin || lot.type,
    });
    remaining -= take;
  }

  return {
    allocations,
    totalAllocatedPesewas: requestedPesewas - remaining,
    shortfallPesewas: remaining,
  };
}

/**
 * Computes the customer-credit subledger liability summary.
 * Enforces the Round 10 GL(2230) invariant:
 *   GL(2230) === Available (remainingPesewas) + Active Reserved (unterminated RESERVE allocations)
 */
export function computeCustomerCreditLiabilitySummary(params: {
  availableRemainingPesewas: bigint;
  activeReservedPesewas: bigint;
  gl2230BalancePesewas?: bigint | null;
}) {
  const totalLiabilityPesewas = params.availableRemainingPesewas + params.activeReservedPesewas;
  const isReconciled =
    params.gl2230BalancePesewas === null || params.gl2230BalancePesewas === undefined
      ? true
      : totalLiabilityPesewas === params.gl2230BalancePesewas;

  return {
    availablePesewas: params.availableRemainingPesewas,
    reservedPesewas: params.activeReservedPesewas,
    totalLiabilityPesewas,
    glVariancePesewas:
      params.gl2230BalancePesewas !== null && params.gl2230BalancePesewas !== undefined
        ? totalLiabilityPesewas - params.gl2230BalancePesewas
        : null,
    isReconciled,
  };
}

/**
 * Enforces the authoritative sale settlement invariant in integer pesewas:
 *   totalAmountP === amountPaidP + creditAppliedP + balanceDueP
 */
export function validateSaleSettlementInvariant(params: {
  totalAmountPesewas: bigint;
  amountPaidPesewas: bigint;
  creditAppliedPesewas: bigint;
  balanceDuePesewas: bigint;
}): { valid: boolean; reason?: string } {
  const { totalAmountPesewas, amountPaidPesewas, creditAppliedPesewas, balanceDuePesewas } = params;
  if (
    totalAmountPesewas < BigInt(0) ||
    amountPaidPesewas < BigInt(0) ||
    creditAppliedPesewas < BigInt(0) ||
    balanceDuePesewas < BigInt(0)
  ) {
    return { valid: false, reason: "Sale settlement amounts cannot be negative." };
  }
  const sum = amountPaidPesewas + creditAppliedPesewas + balanceDuePesewas;
  if (sum !== totalAmountPesewas) {
    return {
      valid: false,
      reason: `Sale settlement invariant violated: totalAmount (${totalAmountPesewas}p) !== amountPaid (${amountPaidPesewas}p) + creditApplied (${creditAppliedPesewas}p) + balanceDue (${balanceDuePesewas}p).`,
    };
  }
  return { valid: true };
}

export interface RefundTenderAllocationInput {
  requestedRefundPesewas: bigint;
  currentBalanceDuePesewas: bigint;
  remainingCapsByTender: Partial<Record<CreditTenderType, bigint>>;
  overrideToStoreCredit?: boolean;
  requestedRefundMethod?: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CARD" | "OTHER" | "CUSTOMER_CREDIT";
}

export interface RefundTenderAllocationResult {
  balanceReductionPesewas: bigint;
  netRefundPesewas: bigint;
  allocations: Array<{ tenderType: CreditTenderType; amountPesewas: bigint }>;
  totalCashOrDigitalRefundPesewas: bigint;
  storeCreditRestoredPesewas: bigint;
  excessNewStoreCreditPesewas: bigint;
  crossMethodOverrideUsed: boolean;
}

/**
 * Pure BigInt Hamilton / Largest Remainder tender-by-tender refund allocator.
 * Zero floating-point Number math. Deterministic tie-break order:
 *   CASH -> MOBILE_MONEY -> BANK_TRANSFER -> CARD -> OTHER -> STORE_CREDIT
 * Strictly prohibits converting STORE_CREDIT into cash/MoMo/bank/card.
 */
export function allocateBigIntRefundByTender(
  input: RefundTenderAllocationInput
): RefundTenderAllocationResult {
  const reqP = input.requestedRefundPesewas;
  if (reqP <= BigInt(0)) {
    throw new Error("Refund amount must be greater than zero.");
  }

  const curBalP = input.currentBalanceDuePesewas > BigInt(0) ? input.currentBalanceDuePesewas : BigInt(0);
  const balanceReductionP = reqP < curBalP ? reqP : curBalP;
  const netRefundP = reqP - balanceReductionP;

  const caps = new Map<CreditTenderType, bigint>();
  let totalCapP = BigInt(0);
  for (const t of TENDER_TIE_BREAK_ORDER) {
    const raw = input.remainingCapsByTender[t] ?? BigInt(0);
    const clean = raw > BigInt(0) ? raw : BigInt(0);
    caps.set(t, clean);
    totalCapP += clean;
  }

  if (netRefundP > totalCapP) {
    throw new Error(
      `Refund amount (${netRefundP}p) exceeds remaining refundable tender caps (${totalCapP}p).`
    );
  }

  if (netRefundP === BigInt(0)) {
    return {
      balanceReductionPesewas: balanceReductionP,
      netRefundPesewas: BigInt(0),
      allocations: [],
      totalCashOrDigitalRefundPesewas: BigInt(0),
      storeCreditRestoredPesewas: BigInt(0),
      excessNewStoreCreditPesewas: BigInt(0),
      crossMethodOverrideUsed: false,
    };
  }

  const creditCapP = caps.get("STORE_CREDIT") || BigInt(0);

  // Explicit CUSTOMER_CREDIT refund request (cross-method override required if cash/digital tenders exist)
  if (input.requestedRefundMethod === "CUSTOMER_CREDIT") {
    const nonCreditCapP = totalCapP - creditCapP;
    if (netRefundP > creditCapP && nonCreditCapP > BigInt(0) && input.overrideToStoreCredit === false) {
      throw new Error(
        "Cross-method refund to Store Credit requires explicit owner approval."
      );
    }
    const restoredP = netRefundP < creditCapP ? netRefundP : creditCapP;
    const excessP = netRefundP - restoredP;
    const allocations: Array<{ tenderType: CreditTenderType; amountPesewas: bigint }> = [];
    if (netRefundP > BigInt(0)) {
      allocations.push({ tenderType: "STORE_CREDIT", amountPesewas: netRefundP });
    }
    return {
      balanceReductionPesewas: balanceReductionP,
      netRefundPesewas: netRefundP,
      allocations,
      totalCashOrDigitalRefundPesewas: BigInt(0),
      storeCreditRestoredPesewas: restoredP,
      excessNewStoreCreditPesewas: excessP,
      crossMethodOverrideUsed: excessP > BigInt(0),
    };
  }

  // Strictly prohibit refunding store credit as cash/MoMo/bank/card
  const activeTenders = TENDER_TIE_BREAK_ORDER.filter((t) => (caps.get(t) || BigInt(0)) > BigInt(0));
  if (activeTenders.length === 1 && activeTenders[0] === "STORE_CREDIT") {
    // Store-credit-only sale ALWAYS restores store credit regardless of requested cash/MoMo method
    if (
      input.requestedRefundMethod &&
      input.overrideToStoreCredit !== true
    ) {
      throw new Error("Store credit purchases cannot be refunded as cash, MoMo, bank, or card.");
    }
    return {
      balanceReductionPesewas: balanceReductionP,
      netRefundPesewas: netRefundP,
      allocations: [{ tenderType: "STORE_CREDIT", amountPesewas: netRefundP }],
      totalCashOrDigitalRefundPesewas: BigInt(0),
      storeCreditRestoredPesewas: netRefundP,
      excessNewStoreCreditPesewas: BigInt(0),
      crossMethodOverrideUsed: false,
    };
  }

  // Hamilton / Largest Remainder proportional allocation in strict BigInt
  const computed = activeTenders.map((tenderType, orderIndex) => {
    const cap = caps.get(tenderType)!;
    const numerator = netRefundP * cap;
    const floorVal = numerator / totalCapP;
    const rem = numerator % totalCapP;
    return { tenderType, cap, orderIndex, alloc: floorVal, rem };
  });

  let sumFloor = BigInt(0);
  for (const c of computed) sumFloor += c.alloc;
  let leftover = netRefundP - sumFloor;

  const sortedByRemainder = [...computed].sort((a, b) => {
    if (b.rem > a.rem) return 1;
    if (b.rem < a.rem) return -1;
    return a.orderIndex - b.orderIndex; // Deterministic tie-break: CASH -> MOBILE_MONEY -> BANK_TRANSFER -> CARD -> OTHER -> STORE_CREDIT
  });

  while (leftover > BigInt(0)) {
    let progressed = false;
    for (const c of sortedByRemainder) {
      if (leftover <= BigInt(0)) break;
      if (c.alloc < c.cap) {
        c.alloc += BigInt(1);
        leftover -= BigInt(1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const allocations: Array<{ tenderType: CreditTenderType; amountPesewas: bigint }> = [];
  let totalCashOrDigital = BigInt(0);
  let storeCreditRestored = BigInt(0);

  for (const t of TENDER_TIE_BREAK_ORDER) {
    const entry = computed.find((c) => c.tenderType === t);
    if (!entry || entry.alloc <= BigInt(0)) continue;
    allocations.push({ tenderType: t, amountPesewas: entry.alloc });
    if (t === "STORE_CREDIT") {
      storeCreditRestored += entry.alloc;
    } else {
      totalCashOrDigital += entry.alloc;
    }
  }

  return {
    balanceReductionPesewas: balanceReductionP,
    netRefundPesewas: netRefundP,
    allocations,
    totalCashOrDigitalRefundPesewas: totalCashOrDigital,
    storeCreditRestoredPesewas: storeCreditRestored,
    excessNewStoreCreditPesewas: BigInt(0),
    crossMethodOverrideUsed: false,
  };
}

export interface HistoricalCreditEntryInput {
  id: string;
  customerId: string;
  type: string;
  amountPesewas: bigint;
  referralAttributionId?: string | null;
  createdAt: Date;
}

export interface HistoricalBackfillCustomerResult {
  customerId: string;
  status: "MIGRATED" | "UNRESOLVED_HOLD";
  reason?: string;
  expectedNetBalancePesewas: bigint;
  lots: Array<{
    entryId: string;
    remainingPesewas: bigint;
    rootSourceEntryId: string;
    rootOrigin: string;
  }>;
}

/**
 * Evidence-based FIFO historical credit backfill (never infers redemptions without debit rows).
 * Flags negative raw balances or unmatched reversals as UNRESOLVED_HOLD.
 */
export function computeHistoricalCreditBackfill(
  entries: HistoricalCreditEntryInput[]
): HistoricalBackfillCustomerResult[] {
  const byCustomer = new Map<string, HistoricalCreditEntryInput[]>();
  for (const e of entries) {
    const arr = byCustomer.get(e.customerId) || [];
    arr.push(e);
    byCustomer.set(e.customerId, arr);
  }

  const results: HistoricalBackfillCustomerResult[] = [];

  for (const [customerId, rawList] of byCustomer.entries()) {
    const sorted = [...rawList].sort((a, b) => {
      const tDiff = a.createdAt.getTime() - b.createdAt.getTime();
      if (tDiff !== 0) return tDiff;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    let totalCredits = BigInt(0);
    let totalDebits = BigInt(0);
    const lots: Array<{
      entryId: string;
      type: string;
      referralAttributionId?: string | null;
      remainingPesewas: bigint;
      rootSourceEntryId: string;
      rootOrigin: string;
    }> = [];

    let unresolvedReason: string | null = null;

    for (const e of sorted) {
      if (e.type === "REFERRAL_REWARD" || e.type === "REFUND_ISSUANCE" || e.type === "REVERSAL") {
        totalCredits += e.amountPesewas;
        lots.push({
          entryId: e.id,
          type: e.type,
          referralAttributionId: e.referralAttributionId,
          remainingPesewas: e.amountPesewas,
          rootSourceEntryId: e.id,
          rootOrigin: e.type,
        });
      } else if (e.type === "REFERRAL_REVERSAL") {
        totalDebits += e.amountPesewas;
        const target = e.referralAttributionId
          ? lots.find(
              (l) =>
                l.type === "REFERRAL_REWARD" &&
                l.referralAttributionId === e.referralAttributionId
            )
          : undefined;
        if (!target) {
          unresolvedReason = `Unmatched REFERRAL_REVERSAL (${e.id}) with no matching source REFERRAL_REWARD.`;
          break;
        }
        if (e.amountPesewas > target.remainingPesewas) {
          unresolvedReason = `REFERRAL_REVERSAL (${e.id}) exceeds remaining source lot (${target.entryId}).`;
          break;
        }
        target.remainingPesewas -= e.amountPesewas;
      } else if (e.type === "CREDIT_REDEMPTION" || e.type === "CASH_PAYOUT") {
        totalDebits += e.amountPesewas;
        let rem = e.amountPesewas;
        for (const l of lots) {
          if (rem <= BigInt(0)) break;
          if (l.remainingPesewas <= BigInt(0)) continue;
          const take = l.remainingPesewas < rem ? l.remainingPesewas : rem;
          l.remainingPesewas -= take;
          rem -= take;
        }
        if (rem > BigInt(0)) {
          unresolvedReason = `Debit (${e.id}: ${e.type}) exceeded chronologically prior credit lots.`;
          break;
        }
      }
    }

    const rawNet = totalCredits - totalDebits;
    if (!unresolvedReason && rawNet < BigInt(0)) {
      unresolvedReason = `Negative raw net balance (${rawNet}p).`;
    }

    if (unresolvedReason) {
      results.push({
        customerId,
        status: "UNRESOLVED_HOLD",
        reason: unresolvedReason,
        expectedNetBalancePesewas: rawNet > BigInt(0) ? rawNet : BigInt(0),
        lots: [],
      });
    } else {
      results.push({
        customerId,
        status: "MIGRATED",
        expectedNetBalancePesewas: rawNet,
        lots: lots.map((l) => ({
          entryId: l.entryId,
          remainingPesewas: l.remainingPesewas,
          rootSourceEntryId: l.rootSourceEntryId,
          rootOrigin: l.rootOrigin,
        })),
      });
    }
  }

  return results;
}
