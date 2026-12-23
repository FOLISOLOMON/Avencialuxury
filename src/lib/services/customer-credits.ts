import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { CustomerCreditEntryType, PaymentStatus, Prisma } from "@prisma/client";
import { fromPesewas, toPesewas } from "@/lib/calculations/reporting-engine";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import {
  createFinancialEvent,
  createJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";
import { checkPostingCutoverEligibility } from "./expenses";
import {
  RESERVATION_HOLD_HOURS,
  RETURN_GRACE_WINDOW_DAYS,
  bigIntPesewasToNumber,
  selectFifoCreditLots,
  toBigIntPesewas,
  validateSaleSettlementInvariant,
} from "./customer-credits-core";

export * from "./customer-credits-core";

export interface RedeemCustomerCreditInput {
  businessId: string;
  customerId: string;
  saleId: string;
  amount: number;
  userId?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export interface PayoutCustomerCreditInput {
  businessId: string;
  customerId: string;
  amount: number;
  userId?: string | null;
  reference?: string | null;
  notes?: string | null;
}

/**
 * Legacy-compatible net customer credit calculation (pesewas).
 * Excludes UNRESOLVED_HOLD rows and supports new reservation/expiry entry types.
 */
export function computeNetCustomerCreditPesewas(
  entries: Array<{
    type: CustomerCreditEntryType | string;
    amountPesewas?: bigint | number | null;
    amount?: unknown;
    remainingPesewas?: bigint | number | null;
    expiresAt?: Date | string | null;
    migrationStatus?: string | null;
    rootSourceEntryId?: string | null;
  }>,
  now: Date = new Date()
): number {
  const activeEntries = entries.filter((e) => e.migrationStatus !== "UNRESOLVED_HOLD");
  const hasMigratedLots = activeEntries.some(
    (e) =>
      e.migrationStatus === "MIGRATED" &&
      (e.rootSourceEntryId ||
        (e.remainingPesewas !== null && e.remainingPesewas !== undefined && Number(e.remainingPesewas) > 0))
  );

  if (hasMigratedLots) {
    let availableP = 0;
    let legacyBalanceP = 0;
    for (const e of activeEntries) {
      if (e.migrationStatus === "LEGACY_UNMIGRATED") {
        const amtP =
          e.amountPesewas !== null && e.amountPesewas !== undefined
            ? Number(e.amountPesewas)
            : toPesewas(e.amount as any);
        if (e.type === "REFUND_ISSUANCE" || e.type === "REVERSAL" || e.type === "REFERRAL_REWARD") {
          legacyBalanceP += amtP;
        } else if (
          e.type === "CREDIT_REDEMPTION" ||
          e.type === "CASH_PAYOUT" ||
          e.type === "REFERRAL_REVERSAL" ||
          e.type === "CREDIT_EXPIRY"
        ) {
          legacyBalanceP -= amtP;
        }
        continue;
      }

      if (e.type === "REFUND_ISSUANCE" || e.type === "REVERSAL" || e.type === "REFERRAL_REWARD") {
        const remP =
          e.remainingPesewas !== null && e.remainingPesewas !== undefined
            ? Number(e.remainingPesewas)
            : 0;
        if (remP <= 0) continue;
        if (e.expiresAt) {
          const expDate = e.expiresAt instanceof Date ? e.expiresAt : new Date(e.expiresAt);
          if (!Number.isNaN(expDate.getTime()) && expDate.getTime() <= now.getTime()) {
            continue;
          }
        }
        availableP += remP;
      }
    }
    return Math.max(0, availableP + Math.max(0, legacyBalanceP));
  }

  let balanceP = 0;
  for (const e of activeEntries) {
    const amtP =
      e.amountPesewas !== null && e.amountPesewas !== undefined
        ? Number(e.amountPesewas)
        : toPesewas(e.amount as any);
    if (
      e.type === "REFUND_ISSUANCE" ||
      e.type === "REVERSAL" ||
      e.type === "REFERRAL_REWARD" ||
      e.type === "CREDIT_RESERVATION_RELEASE"
    ) {
      balanceP += amtP;
    } else if (
      e.type === "CREDIT_REDEMPTION" ||
      e.type === "CASH_PAYOUT" ||
      e.type === "REFERRAL_REVERSAL" ||
      e.type === "CREDIT_RESERVATION" ||
      e.type === "CREDIT_EXPIRY"
    ) {
      balanceP -= amtP;
    }
  }
  return Math.max(0, balanceP);
}

/**
 * Helper to post balanced GL journals for Customer Credit events ONLY when the business
 * has activated GL cutover (Setting.cutoverActivatedAt) and required COA accounts exist.
 */
export async function postCreditJournalIfCutoverActive(
  tx: any,
  params: {
    businessId: string;
    eventType: FinancialEventTypeEnum;
    sourceType: string;
    sourceId: string;
    idempotencyKey: string;
    description: string;
    debitAccountCode: string;
    creditAccountCode: string;
    amountPesewas: bigint;
    actorId?: string | null;
    metadata?: any;
  }
): Promise<string | null> {
  if (params.amountPesewas <= BigInt(0)) return null;
  if (typeof tx?.account?.findUnique !== "function" || typeof tx?.financialEvent?.create !== "function") {
    return null;
  }

  const gate = await checkPostingCutoverEligibility(params.businessId, tx);
  if (!gate.eligible) return null;

  const [debitAcct, creditAcct] = await Promise.all([
    tx.account.findUnique({
      where: { businessId_code: { businessId: params.businessId, code: params.debitAccountCode } },
    }),
    tx.account.findUnique({
      where: { businessId_code: { businessId: params.businessId, code: params.creditAccountCode } },
    }),
  ]);
  if (!debitAcct || !creditAcct) return null;

  const amountNum = bigIntPesewasToNumber(params.amountPesewas);
  const fe = await createFinancialEvent(
    {
      businessId: params.businessId,
      eventType: params.eventType,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      idempotencyKey: params.idempotencyKey,
      metadata: params.metadata || null,
    },
    tx
  );
  if ((fe as any).isIdempotentReplay) {
    return fe.id;
  }

  await createJournalTransaction(
    {
      businessId: params.businessId,
      eventId: fe.id,
      description: params.description,
      transactionDate: new Date(),
      postedById: params.actorId || undefined,
      autoPost: true,
      lines: [
        {
          accountId: debitAcct.id,
          debit: amountNum,
          credit: 0,
          description: `${params.eventType} debit (${params.debitAccountCode})`,
        },
        {
          accountId: creditAcct.id,
          debit: 0,
          credit: amountNum,
          description: `${params.eventType} credit (${params.creditAccountCode})`,
        },
      ],
    },
    tx
  );

  return fe.id;
}

export async function getCustomerCreditBalance(
  businessId: string,
  customerId: string,
  client?: any
): Promise<{ balancePesewas: number; balance: number }> {
  const db = client || prisma;
  const entries = await db.customerCreditEntry.findMany({
    where: { businessId, customerId },
    select: {
      type: true,
      amountPesewas: true,
      amount: true,
      remainingPesewas: true,
      expiresAt: true,
      migrationStatus: true,
      rootSourceEntryId: true,
    },
  });
  const balancePesewas = computeNetCustomerCreditPesewas(entries);
  return { balancePesewas, balance: fromPesewas(balancePesewas) };
}

export async function getCustomerCreditHistory(businessId: string, customerId: string) {
  await ensureDefaultBusiness(businessId);
  return prisma.customerCreditEntry.findMany({
    where: { businessId, customerId },
    orderBy: { createdAt: "desc" },
    include: {
      sale: { select: { id: true, saleDate: true, totalAmount: true } },
      saleRefund: { select: { id: true, refundNumber: true, refundDate: true } },
      createdBy: { select: { id: true, name: true } },
    },
  });
}

async function consumeFifoLotsInTx(
  tx: any,
  params: {
    businessId: string;
    customerId: string;
    requestedPesewas: bigint;
    now: Date;
  }
) {
  const rawLots = await tx.customerCreditEntry.findMany({
    where: {
      businessId: params.businessId,
      customerId: params.customerId,
      type: { in: ["REFERRAL_REWARD", "REFUND_ISSUANCE", "REVERSAL"] },
      migrationStatus: { not: "UNRESOLVED_HOLD" },
      remainingPesewas: { gt: BigInt(0) },
    },
    orderBy: { createdAt: "asc" },
  });

  const selection = selectFifoCreditLots(
    rawLots.map((l: any) => ({
      id: l.id,
      type: l.type,
      remainingPesewas: BigInt(l.remainingPesewas),
      expiresAt: l.expiresAt ? new Date(l.expiresAt) : null,
      createdAt: new Date(l.createdAt),
      rootSourceEntryId: l.rootSourceEntryId,
      rootOrigin: l.rootOrigin,
    })),
    params.requestedPesewas,
    params.now
  );

  if (selection.shortfallPesewas > BigInt(0)) {
    throw new Error(
      `Insufficient customer credit: requested GH₵${bigIntPesewasToNumber(params.requestedPesewas).toFixed(2)} exceeds available non-expired credit GH₵${bigIntPesewasToNumber(selection.totalAllocatedPesewas).toFixed(2)}.`
    );
  }

  for (const alloc of selection.allocations) {
    const updated = await tx.customerCreditEntry.updateMany({
      where: {
        id: alloc.sourceEntryId,
        remainingPesewas: { gte: alloc.amountPesewas },
      },
      data: {
        remainingPesewas: { decrement: alloc.amountPesewas },
      },
    });
    if (updated.count === 0) {
      throw new Error("Concurrent customer credit conflict: please retry.");
    }
  }

  return selection.allocations;
}

/**
 * Caller MUST already hold lock 3 (cust_credit:{customerId}).
 * Redeems available non-expired FIFO credit lots against a Sale inside the same tx.
 * Does NOT create cash SalePayment records. Posts Dr 2230 / Cr 1210 when cutover is active.
 */
export async function redeemCustomerCreditInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    saleId: string;
    amountPesewas: bigint;
    userId?: string | null;
    reference?: string | null;
    notes?: string | null;
    now?: Date;
  }
) {
  const now = input.now || new Date();
  if (input.amountPesewas <= BigInt(0)) {
    throw new Error("Credit redemption amount must be greater than zero.");
  }

  const sale = await tx.sale.findFirst({
    where: { id: input.saleId, businessId: input.businessId, customerId: input.customerId },
  });
  if (!sale || sale.status === "VOIDED" || sale.status === "REFUNDED") {
    throw new Error("Target sale not found or cannot receive customer credit redemption.");
  }

  const curBalP = toBigIntPesewas(sale.balanceDue);
  const curPaidP = toBigIntPesewas(sale.amountPaid);
  const curCreditP = toBigIntPesewas(sale.creditAppliedPesewas ?? sale.creditApplied ?? 0);
  const totalSaleP = toBigIntPesewas(sale.totalAmount);

  if (curBalP <= BigInt(0)) {
    throw new Error("Target sale has no remaining balanceDue to settle.");
  }
  if (input.amountPesewas > curBalP) {
    throw new Error(
      `Credit redemption (GH₵${bigIntPesewasToNumber(input.amountPesewas).toFixed(2)}) exceeds sale balanceDue (GH₵${bigIntPesewasToNumber(curBalP).toFixed(2)}).`
    );
  }

  const consumedLots = await consumeFifoLotsInTx(tx, {
    businessId: input.businessId,
    customerId: input.customerId,
    requestedPesewas: input.amountPesewas,
    now,
  });

  const nextCreditP = curCreditP + input.amountPesewas;
  const nextBalP = curBalP - input.amountPesewas;
  const invCheck = validateSaleSettlementInvariant({
    totalAmountPesewas: totalSaleP,
    amountPaidPesewas: curPaidP,
    creditAppliedPesewas: nextCreditP,
    balanceDuePesewas: nextBalP,
  });
  if (!invCheck.valid) {
    throw new Error(invCheck.reason || "Sale settlement invariant violated.");
  }

  const nextPayStatus = nextBalP === BigInt(0) ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
  const nextSaleStatus = nextBalP === BigInt(0) ? "COMPLETED" : "PARTIAL";

  await tx.sale.update({
    where: { id: sale.id },
    data: {
      creditApplied: new Prisma.Decimal(bigIntPesewasToNumber(nextCreditP)),
      creditAppliedPesewas: nextCreditP,
      balanceDue: new Prisma.Decimal(bigIntPesewasToNumber(nextBalP)),
      paymentStatus: nextPayStatus,
      status: nextSaleStatus,
    },
  });

  const entry = await tx.customerCreditEntry.create({
    data: {
      businessId: input.businessId,
      customerId: input.customerId,
      saleId: sale.id,
      createdById: input.userId || null,
      type: "CREDIT_REDEMPTION",
      amount: new Prisma.Decimal(bigIntPesewasToNumber(input.amountPesewas)),
      amountPesewas: input.amountPesewas,
      remainingPesewas: BigInt(0),
      migrationStatus: "MIGRATED",
      reference: input.reference || `CRED-${sale.id.slice(-6)}`,
      notes: input.notes || `Store credit applied to Sale #${sale.id.slice(-6)}`,
    },
  });

  for (const alloc of consumedLots) {
    await tx.customerCreditAllocation.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        sourceEntryId: alloc.sourceEntryId,
        eventType: "REDEEM",
        triggerEntryId: entry.id,
        saleId: sale.id,
        amountPesewas: alloc.amountPesewas,
        idempotencyKey: `alloc:redeem:sale:${sale.id}:${alloc.sourceEntryId}`,
      },
    });
  }

  const feId = await postCreditJournalIfCutoverActive(tx, {
    businessId: input.businessId,
    eventType: FinancialEventTypeEnum.CREDIT_REDEMPTION,
    sourceType: "CUSTOMER_CREDIT",
    sourceId: entry.id,
    idempotencyKey: `fe_cred_redeem_${entry.id}`,
    description: `Store credit redeemed on Sale #${sale.id.slice(-6)}`,
    debitAccountCode: "2230",
    creditAccountCode: "1210",
    amountPesewas: input.amountPesewas,
    actorId: input.userId || null,
    metadata: { saleId: sale.id, customerId: input.customerId },
  });

  if (feId) {
    await tx.customerCreditEntry.update({
      where: { id: entry.id },
      data: { financialEventId: feId },
    });
  }

  return { entry, nextBalanceDue: bigIntPesewasToNumber(nextBalP) };
}

/**
 * Redeems stored customer credit against an outstanding Sale balanceDue.
 * Does NOT create cash SalePayment records and does NOT inflate cash collected or expenses.
 */
export async function redeemCustomerCredit(input: RedeemCustomerCreditInput) {
  await ensureDefaultBusiness(input.businessId);
  const amountPesewas = toBigIntPesewas(input.amount);
  if (amountPesewas <= BigInt(0)) {
    throw new Error("Credit redemption amount must be greater than zero.");
  }

  const result = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `${input.businessId}:cust_credit:${input.customerId}`);
      return redeemCustomerCreditInTx(tx, {
        businessId: input.businessId,
        customerId: input.customerId,
        saleId: input.saleId,
        amountPesewas,
        userId: input.userId || null,
        reference: input.reference || null,
        notes: input.notes || null,
      });
    },
    { maxWait: 10000, timeout: 20000 }
  );

  if (result.nextBalanceDue === 0) {
    try {
      const { issueReferralRewardForSale } = await import("@/lib/marketing/referrals");
      await issueReferralRewardForSale(input.businessId, input.saleId, input.userId || null);
    } catch (err) {
      console.error("Failed to evaluate referral reward after customer credit settlement:", err);
    }
  }

  return result;
}

/**
 * Caller MUST hold lock 2 (online_order_credit:{orderId}) -> lock 3 (cust_credit:{customerId}).
 * Holds FIFO customer credit against an unconverted OnlineOrder without extinguishing GL(2230).
 */
export async function reserveCustomerCreditInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    onlineOrderId: string;
    orderReference: string;
    requestedPesewas: bigint;
    now?: Date;
  }
) {
  const now = input.now || new Date();
  if (input.requestedPesewas <= BigInt(0)) {
    return { reservedPesewas: BigInt(0), reservationExpiresAt: null as Date | null, entryId: null as string | null };
  }

  const consumedLots = await consumeFifoLotsInTx(tx, {
    businessId: input.businessId,
    customerId: input.customerId,
    requestedPesewas: input.requestedPesewas,
    now,
  });

  const reservationExpiresAt = new Date(now.getTime() + RESERVATION_HOLD_HOURS * 60 * 60 * 1000);
  const entry = await tx.customerCreditEntry.create({
    data: {
      businessId: input.businessId,
      customerId: input.customerId,
      onlineOrderId: input.onlineOrderId,
      type: "CREDIT_RESERVATION",
      amount: new Prisma.Decimal(bigIntPesewasToNumber(input.requestedPesewas)),
      amountPesewas: input.requestedPesewas,
      remainingPesewas: BigInt(0),
      reservationExpiresAt,
      migrationStatus: "MIGRATED",
      reference: `RES-${input.orderReference}`,
      notes: `Store credit reserved for Online Order ${input.orderReference} (${RESERVATION_HOLD_HOURS}h hold)`,
    },
  });

  for (const alloc of consumedLots) {
    await tx.customerCreditAllocation.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        sourceEntryId: alloc.sourceEntryId,
        eventType: "RESERVE",
        triggerEntryId: entry.id,
        onlineOrderId: input.onlineOrderId,
        amountPesewas: alloc.amountPesewas,
        idempotencyKey: `alloc:reserve:${input.onlineOrderId}:${alloc.sourceEntryId}`,
      },
    });
  }

  return {
    reservedPesewas: input.requestedPesewas,
    reservationExpiresAt,
    entryId: entry.id,
  };
}

/**
 * Caller MUST hold lock 2 (online_order_credit:{orderId}) -> lock 3 (cust_credit:{customerId}).
 * Releases any unterminated RESERVE allocations on an OnlineOrder (or expires them immediately if source expired).
 */
export async function releaseOnlineOrderCreditReservationInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    onlineOrderId: string;
    reason: string;
    actorId?: string | null;
    terminalEventType?: "RELEASE" | "REVERSE";
    now?: Date;
  }
) {
  const now = input.now || new Date();
  const termType = input.terminalEventType || "RELEASE";

  const reserveAllocs = await tx.customerCreditAllocation.findMany({
    where: {
      businessId: input.businessId,
      customerId: input.customerId,
      onlineOrderId: input.onlineOrderId,
      eventType: "RESERVE",
    },
    include: {
      sourceEntry: true,
      childAllocations: {
        where: { eventType: { in: ["RELEASE", "REDEEM", "REVERSE", "EXPIRE"] } },
      },
    },
  });

  const activeReserves = reserveAllocs.filter((r: any) => r.childAllocations.length === 0);
  if (activeReserves.length === 0) {
    return { releasedPesewas: BigInt(0), expiredPesewas: BigInt(0) };
  }

  let releasedPesewas = BigInt(0);
  let expiredPesewas = BigInt(0);

  for (const res of activeReserves) {
    const amt = BigInt(res.amountPesewas);
    const sourceExpired =
      res.sourceEntry?.expiresAt && new Date(res.sourceEntry.expiresAt).getTime() <= now.getTime();

    const triggerEntry = await tx.customerCreditEntry.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        onlineOrderId: input.onlineOrderId,
        createdById: input.actorId || null,
        type: sourceExpired ? "CREDIT_EXPIRY" : "CREDIT_RESERVATION_RELEASE",
        amount: new Prisma.Decimal(bigIntPesewasToNumber(amt)),
        amountPesewas: amt,
        remainingPesewas: BigInt(0),
        migrationStatus: "MIGRATED",
        reference: `REL-${input.onlineOrderId.slice(-6)}`,
        notes: input.reason,
      },
    });

    await tx.customerCreditAllocation.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        sourceEntryId: res.sourceEntryId,
        eventType: sourceExpired ? "EXPIRE" : termType,
        triggerEntryId: triggerEntry.id,
        parentAllocationId: res.id,
        onlineOrderId: input.onlineOrderId,
        amountPesewas: amt,
        idempotencyKey: `alloc:${sourceExpired ? "expire" : termType.toLowerCase()}:${res.id}`,
      },
    });

    if (sourceExpired) {
      expiredPesewas += amt;
      const isReferral = (res.sourceEntry?.rootOrigin || res.sourceEntry?.type) === "REFERRAL_REWARD";
      await postCreditJournalIfCutoverActive(tx, {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.CREDIT_EXPIRY,
        sourceType: "CUSTOMER_CREDIT",
        sourceId: triggerEntry.id,
        idempotencyKey: `fe_cred_exp_${triggerEntry.id}`,
        description: `Expired credit released from abandoned order ${input.onlineOrderId.slice(-6)}`,
        debitAccountCode: "2230",
        creditAccountCode: isReferral ? "6130" : "4190",
        amountPesewas: amt,
        actorId: input.actorId || null,
      });
    } else if (termType === "RELEASE") {
      releasedPesewas += amt;
      await tx.customerCreditEntry.update({
        where: { id: res.sourceEntryId },
        data: { remainingPesewas: { increment: amt } },
      });
    }
  }

  await tx.onlineOrder.update({
    where: { id: input.onlineOrderId },
    data: { storeCreditApplied: new Prisma.Decimal(0), creditReservationExpiresAt: null },
  });

  return { releasedPesewas, expiredPesewas };
}

/**
 * Caller MUST hold lock 2 (online_order_credit:{orderId}) -> lock 3 (cust_credit:{customerId}).
 * Converts unterminated RESERVE allocations into terminal REDEEM allocations bound to the new Sale.
 */
export async function convertReservedCreditToRedemptionInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    onlineOrderId: string;
    saleId: string;
    actorId?: string | null;
  }
) {
  const reserveAllocs = await tx.customerCreditAllocation.findMany({
    where: {
      businessId: input.businessId,
      customerId: input.customerId,
      onlineOrderId: input.onlineOrderId,
      eventType: "RESERVE",
    },
    include: {
      childAllocations: {
        where: { eventType: { in: ["RELEASE", "REDEEM", "REVERSE", "EXPIRE"] } },
      },
    },
  });

  const activeReserves = reserveAllocs.filter((r: any) => r.childAllocations.length === 0);
  if (activeReserves.length === 0) {
    return { redeemedPesewas: BigInt(0), entryId: null as string | null };
  }

  let totalP = BigInt(0);
  for (const r of activeReserves) totalP += BigInt(r.amountPesewas);

  const sale = await tx.sale.findUniqueOrThrow({ where: { id: input.saleId } });
  const curBalP = toBigIntPesewas(sale.balanceDue);
  const curPaidP = toBigIntPesewas(sale.amountPaid);
  const curCreditP = toBigIntPesewas(sale.creditAppliedPesewas ?? sale.creditApplied ?? 0);
  const totalSaleP = toBigIntPesewas(sale.totalAmount);

  const nextCreditP = curCreditP + totalP;
  const nextBalP = curBalP >= totalP ? curBalP - totalP : BigInt(0);
  const invCheck = validateSaleSettlementInvariant({
    totalAmountPesewas: totalSaleP,
    amountPaidPesewas: curPaidP,
    creditAppliedPesewas: nextCreditP,
    balanceDuePesewas: nextBalP,
  });
  if (!invCheck.valid) {
    throw new Error(invCheck.reason || "Sale settlement invariant violated during order conversion.");
  }

  await tx.sale.update({
    where: { id: input.saleId },
    data: {
      creditApplied: new Prisma.Decimal(bigIntPesewasToNumber(nextCreditP)),
      creditAppliedPesewas: nextCreditP,
      balanceDue: new Prisma.Decimal(bigIntPesewasToNumber(nextBalP)),
      paymentStatus: nextBalP === BigInt(0) ? PaymentStatus.PAID : curPaidP > BigInt(0) ? PaymentStatus.PARTIAL : PaymentStatus.UNPAID,
      status: nextBalP === BigInt(0) ? "COMPLETED" : curPaidP > BigInt(0) ? "PARTIAL" : "UNPAID",
    },
  });

  const entry = await tx.customerCreditEntry.create({
    data: {
      businessId: input.businessId,
      customerId: input.customerId,
      saleId: input.saleId,
      onlineOrderId: input.onlineOrderId,
      createdById: input.actorId || null,
      type: "CREDIT_REDEMPTION",
      amount: new Prisma.Decimal(bigIntPesewasToNumber(totalP)),
      amountPesewas: totalP,
      remainingPesewas: BigInt(0),
      migrationStatus: "MIGRATED",
      reference: `CRED-${input.saleId.slice(-6)}`,
      notes: `Reserved credit redeemed upon conversion of Online Order ${input.onlineOrderId.slice(-6)}`,
    },
  });

  for (const res of activeReserves) {
    await tx.customerCreditAllocation.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        sourceEntryId: res.sourceEntryId,
        eventType: "REDEEM",
        triggerEntryId: entry.id,
        parentAllocationId: res.id,
        onlineOrderId: input.onlineOrderId,
        saleId: input.saleId,
        amountPesewas: BigInt(res.amountPesewas),
        idempotencyKey: `alloc:redeem:${res.id}`,
      },
    });
  }

  const feId = await postCreditJournalIfCutoverActive(tx, {
    businessId: input.businessId,
    eventType: FinancialEventTypeEnum.CREDIT_REDEMPTION,
    sourceType: "CUSTOMER_CREDIT",
    sourceId: entry.id,
    idempotencyKey: `fe_cred_redeem_${input.saleId}`,
    description: `Store credit redeemed on Online Order conversion (Sale #${input.saleId.slice(-6)})`,
    debitAccountCode: "2230",
    creditAccountCode: "1210",
    amountPesewas: totalP,
    actorId: input.actorId || null,
    metadata: { saleId: input.saleId, onlineOrderId: input.onlineOrderId, customerId: input.customerId },
  });

  if (feId) {
    await tx.customerCreditEntry.update({ where: { id: entry.id }, data: { financialEventId: feId } });
  }

  return { redeemedPesewas: totalP, entryId: entry.id };
}

/**
 * Caller MUST hold lock 3 (cust_credit:{customerId}) -> lock 4 (refund:{saleId}).
 * Restores redeemed store credit on refund/void with atomic one-time 14-day return grace claim.
 */
export async function restoreRedeemedCreditForRefundInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    saleId: string;
    saleRefundId?: string | null;
    restoreAmountPesewas: bigint;
    actorId?: string | null;
    reason: string;
    now?: Date;
  }
) {
  const now = input.now || new Date();
  if (input.restoreAmountPesewas <= BigInt(0)) return { restoredEntries: [] as any[], expiredPesewas: BigInt(0) };

  const redeemAllocs = await tx.customerCreditAllocation.findMany({
    where: {
      businessId: input.businessId,
      customerId: input.customerId,
      saleId: input.saleId,
      eventType: "REDEEM",
    },
    include: {
      sourceEntry: true,
      childAllocations: {
        where: { eventType: "RESTORE" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  let remainingToRestore = input.restoreAmountPesewas;
  const restoredEntries: any[] = [];
  let expiredPesewas = BigInt(0);

  for (const rAlloc of redeemAllocs) {
    if (remainingToRestore <= BigInt(0)) break;
    const alreadyRestored = rAlloc.childAllocations.reduce(
      (s: bigint, c: any) => s + BigInt(c.amountPesewas),
      BigInt(0)
    );
    const allocCap = BigInt(rAlloc.amountPesewas) - alreadyRestored;
    if (allocCap <= BigInt(0)) continue;

    const restoreP = remainingToRestore < allocCap ? remainingToRestore : allocCap;
    const rootId = rAlloc.sourceEntry?.rootSourceEntryId || rAlloc.sourceEntryId;
    const rootOrigin = rAlloc.sourceEntry?.rootOrigin || rAlloc.sourceEntry?.type || "REFUND_ISSUANCE";
    let targetExpiresAt: Date | null = rAlloc.sourceEntry?.expiresAt
      ? new Date(rAlloc.sourceEntry.expiresAt)
      : null;
    let isImmediatelyExpired = false;

    if (rootOrigin === "REFERRAL_REWARD" && targetExpiresAt && targetExpiresAt.getTime() <= now.getTime()) {
      // Atomic one-time 14-day return grace claim per rootSourceEntryId
      const existingClaim = await tx.customerCreditGraceClaim.findUnique({
        where: { rootSourceEntryId: rootId },
      });
      if (existingClaim) {
        if (new Date(existingClaim.graceExpiresAt).getTime() > now.getTime()) {
          targetExpiresAt = new Date(existingClaim.graceExpiresAt);
        } else {
          targetExpiresAt = new Date(existingClaim.graceExpiresAt);
          isImmediatelyExpired = true;
        }
      } else {
        const graceEnd = new Date(now.getTime() + RETURN_GRACE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
        await tx.customerCreditGraceClaim.create({
          data: {
            businessId: input.businessId,
            rootSourceEntryId: rootId,
            claimedByRefundId: input.saleRefundId || `void-${input.saleId}`,
            graceExpiresAt: graceEnd,
          },
        });
        targetExpiresAt = graceEnd;
      }
    }

    const restoredLot = await tx.customerCreditEntry.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        saleId: input.saleId,
        // Note: saleRefundId is @unique on CustomerCreditEntry so only attach if first lot & no conflict
        createdById: input.actorId || null,
        type: "REFUND_ISSUANCE",
        amount: new Prisma.Decimal(bigIntPesewasToNumber(restoreP)),
        amountPesewas: restoreP,
        remainingPesewas: isImmediatelyExpired ? BigInt(0) : restoreP,
        expiresAt: targetExpiresAt,
        rootSourceEntryId: rootId,
        rootOrigin,
        restoredFromAllocationId: rAlloc.id,
        migrationStatus: "MIGRATED",
        reference: `REST-${(input.saleRefundId || input.saleId).slice(-6)}`,
        notes: isImmediatelyExpired
          ? `Credit restored and immediately expired (grace window exhausted): ${input.reason}`
          : `Store credit restored from Sale #${input.saleId.slice(-6)}: ${input.reason}`,
      },
    });

    await tx.customerCreditAllocation.create({
      data: {
        businessId: input.businessId,
        customerId: input.customerId,
        sourceEntryId: rAlloc.sourceEntryId,
        eventType: "RESTORE",
        triggerEntryId: restoredLot.id,
        parentAllocationId: rAlloc.id,
        saleId: input.saleId,
        saleRefundId: input.saleRefundId || null,
        amountPesewas: restoreP,
        idempotencyKey: `alloc:restore:${input.saleRefundId || `void_${input.saleId}`}:${rAlloc.id}`,
      },
    });

    if (isImmediatelyExpired) {
      expiredPesewas += restoreP;
      const expEntry = await tx.customerCreditEntry.create({
        data: {
          businessId: input.businessId,
          customerId: input.customerId,
          saleId: input.saleId,
          createdById: input.actorId || null,
          type: "CREDIT_EXPIRY",
          amount: new Prisma.Decimal(bigIntPesewasToNumber(restoreP)),
          amountPesewas: restoreP,
          remainingPesewas: BigInt(0),
          rootSourceEntryId: rootId,
          rootOrigin,
          migrationStatus: "MIGRATED",
          reference: `EXP-${restoredLot.id.slice(-6)}`,
          notes: `Restored promotional credit expired (one-time grace window exhausted)`,
        },
      });
      await tx.customerCreditAllocation.create({
        data: {
          businessId: input.businessId,
          customerId: input.customerId,
          sourceEntryId: restoredLot.id,
          eventType: "EXPIRE",
          triggerEntryId: expEntry.id,
          amountPesewas: restoreP,
          idempotencyKey: `alloc:expire:${restoredLot.id}`,
        },
      });
      await postCreditJournalIfCutoverActive(tx, {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.CREDIT_EXPIRY,
        sourceType: "CUSTOMER_CREDIT",
        sourceId: expEntry.id,
        idempotencyKey: `fe_cred_exp_${expEntry.id}`,
        description: `Expired restored credit (${rootOrigin})`,
        debitAccountCode: "2230",
        creditAccountCode: "4190",
        amountPesewas: restoreP,
        actorId: input.actorId || null,
      });
    }

    restoredEntries.push(restoredLot);
    remainingToRestore -= restoreP;
  }

  return { restoredEntries, expiredPesewas };
}

/**
 * DISABLED PER CEO POLICY (Round 12 / CD-3):
 * Customer store credit is strictly non-withdrawable as cash across all origins
 * (REFERRAL_REWARD, REFUND_ISSUANCE, and adjustments). Legitimate refunds of
 * cash/MoMo/bank purchases must flow exclusively through createSaleRefund().
 */
export async function payoutCustomerCredit(_input: PayoutCustomerCreditInput): Promise<never> {
  throw new Error(
    "ERR_CREDIT_WITHDRAWAL_PROHIBITED: Customer store credit is non-withdrawable as cash across all credit origins (REFERRAL_REWARD, REFUND_ISSUANCE, and adjustments)."
  );
}

/**
 * Idempotently sweeps expired unspent customer credit lots (remainingPesewas > 0, expiresAt <= now).
 * Never touches active reserved credit or lots within an active 14-day return grace window.
 * Posts cutover-gated Dr 2230 / Cr 6130 (referral reward) or Cr 4190 (other/breakage).
 */
export async function sweepExpiredCustomerCredits(
  businessId: string,
  now: Date = new Date()
): Promise<{
  businessId: string;
  processedCustomers: number;
  expiredLotsCount: number;
  totalExpiredPesewas: bigint;
}> {
  await ensureDefaultBusiness(businessId);
  const candidateLots = await prisma.customerCreditEntry.findMany({
    where: {
      businessId,
      type: { in: ["REFERRAL_REWARD", "REFUND_ISSUANCE", "REVERSAL"] },
      migrationStatus: { not: "UNRESOLVED_HOLD" },
      remainingPesewas: { gt: BigInt(0) },
      expiresAt: { not: null, lte: now },
    },
    select: { id: true, customerId: true },
    orderBy: [{ customerId: "asc" }, { expiresAt: "asc" }, { id: "asc" }],
  });

  if (candidateLots.length === 0) {
    return {
      businessId,
      processedCustomers: 0,
      expiredLotsCount: 0,
      totalExpiredPesewas: BigInt(0),
    };
  }

  const byCustomer = new Map<string, string[]>();
  for (const lot of candidateLots) {
    const arr = byCustomer.get(lot.customerId) || [];
    arr.push(lot.id);
    byCustomer.set(lot.customerId, arr);
  }

  let expiredLotsCount = 0;
  let totalExpiredPesewas = BigInt(0);

  for (const [customerId, lotIds] of byCustomer.entries()) {
    await prisma.$transaction(
      async (tx) => {
        // Strict global lock hierarchy: 3. cust_credit:{customerId} -> 8. txn_seq
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:cust_credit:${customerId}`);

        const freshLots = await tx.customerCreditEntry.findMany({
          where: {
            id: { in: lotIds },
            businessId,
            customerId,
            migrationStatus: { not: "UNRESOLVED_HOLD" },
            remainingPesewas: { gt: BigInt(0) },
            expiresAt: { not: null, lte: now },
          },
          orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
        });

        for (const lot of freshLots) {
          const amt = BigInt(lot.remainingPesewas);
          if (amt <= BigInt(0)) continue;

          // Respect active 14-day return grace window if root source has an unexpired claim
          const rootId = lot.rootSourceEntryId || lot.id;
          const graceClaim = await tx.customerCreditGraceClaim.findUnique({
            where: { rootSourceEntryId: rootId },
          });
          if (graceClaim && new Date(graceClaim.graceExpiresAt).getTime() > now.getTime()) {
            // Only protect lots that inherited the grace window (expiresAt matches or exceeds grace check)
            if (lot.expiresAt && new Date(lot.expiresAt).getTime() > now.getTime()) {
              continue;
            }
          }

          // Check idempotency: never expire the same lot twice
          const existingExpAlloc = await tx.customerCreditAllocation.findUnique({
            where: { idempotencyKey: `alloc:expire:${lot.id}` },
          });
          if (existingExpAlloc) continue;

          const updated = await tx.customerCreditEntry.updateMany({
            where: { id: lot.id, remainingPesewas: { gte: amt } },
            data: { remainingPesewas: BigInt(0) },
          });
          if (updated.count === 0) continue;

          const expEntry = await tx.customerCreditEntry.create({
            data: {
              businessId,
              customerId,
              type: "CREDIT_EXPIRY",
              amount: new Prisma.Decimal(bigIntPesewasToNumber(amt)),
              amountPesewas: amt,
              remainingPesewas: BigInt(0),
              rootSourceEntryId: rootId,
              rootOrigin: lot.rootOrigin || lot.type,
              migrationStatus: "MIGRATED",
              reference: `EXP-${lot.id.slice(-6)}`,
              notes: `Unused credit expired (${lot.rootOrigin || lot.type})`,
            },
          });

          await tx.customerCreditAllocation.create({
            data: {
              businessId,
              customerId,
              sourceEntryId: lot.id,
              eventType: "EXPIRE",
              triggerEntryId: expEntry.id,
              amountPesewas: amt,
              idempotencyKey: `alloc:expire:${lot.id}`,
            },
          });

          const isOriginalReferral =
            (lot.rootOrigin || lot.type) === "REFERRAL_REWARD" && !lot.restoredFromAllocationId;
          const feId = await postCreditJournalIfCutoverActive(tx, {
            businessId,
            eventType: FinancialEventTypeEnum.CREDIT_EXPIRY,
            sourceType: "CUSTOMER_CREDIT",
            sourceId: expEntry.id,
            idempotencyKey: `fe_cred_exp_${expEntry.id}`,
            description: `Expired unused customer credit (${lot.rootOrigin || lot.type})`,
            debitAccountCode: "2230",
            creditAccountCode: isOriginalReferral ? "6130" : "4190",
            amountPesewas: amt,
            metadata: { sourceLotId: lot.id, rootSourceEntryId: rootId },
          });
          if (feId) {
            await tx.customerCreditEntry.update({
              where: { id: expEntry.id },
              data: { financialEventId: feId },
            });
          }

          expiredLotsCount += 1;
          totalExpiredPesewas += amt;
        }
      },
      { maxWait: 10000, timeout: 20000 }
    );
  }

  return {
    businessId,
    processedCustomers: byCustomer.size,
    expiredLotsCount,
    totalExpiredPesewas,
  };
}

/**
 * Idempotently releases store credit reservations on AWAITING_REVIEW OnlineOrders
 * whose 48-hour hold (creditReservationExpiresAt) has elapsed.
 * Never releases reservations on CONFIRMED/PROCESSING/READY_FOR_DELIVERY or converted orders.
 */
export async function runExpiredCreditReservationSweep(
  businessId: string,
  now: Date = new Date()
): Promise<{
  businessId: string;
  ordersChecked: number;
  ordersReleased: number;
  totalReleasedPesewas: bigint;
  totalExpiredPesewas: bigint;
}> {
  await ensureDefaultBusiness(businessId);
  const expiredOrders = await prisma.onlineOrder.findMany({
    where: {
      businessId,
      status: "AWAITING_REVIEW",
      convertedSaleId: null,
      storeCreditApplied: { gt: new Prisma.Decimal(0) },
      creditReservationExpiresAt: { not: null, lte: now },
      customerId: { not: null },
    },
    select: { id: true, customerId: true, orderReference: true },
    orderBy: [{ creditReservationExpiresAt: "asc" }, { id: "asc" }],
  });

  let ordersReleased = 0;
  let totalReleasedPesewas = BigInt(0);
  let totalExpiredPesewas = BigInt(0);

  for (const ord of expiredOrders) {
    if (!ord.customerId) continue;
    await prisma.$transaction(
      async (tx) => {
        // Strict global lock hierarchy: 2. online_order_credit -> 3. cust_credit -> 8. txn_seq
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:online_order_credit:${ord.id}`);
        await acquireFailClosedAdvisoryLock(tx, `${businessId}:cust_credit:${ord.customerId}`);

        const fresh = await tx.onlineOrder.findFirst({
          where: { id: ord.id, businessId },
          select: {
            id: true,
            status: true,
            convertedSaleId: true,
            customerId: true,
            storeCreditApplied: true,
            creditReservationExpiresAt: true,
          },
        });
        if (
          !fresh ||
          fresh.status !== "AWAITING_REVIEW" ||
          fresh.convertedSaleId ||
          !fresh.customerId ||
          Number(fresh.storeCreditApplied || 0) <= 0 ||
          !fresh.creditReservationExpiresAt ||
          new Date(fresh.creditReservationExpiresAt).getTime() > now.getTime()
        ) {
          return;
        }

        const res = await releaseOnlineOrderCreditReservationInTx(tx, {
          businessId,
          customerId: fresh.customerId,
          onlineOrderId: fresh.id,
          reason: `48-hour credit reservation expired on unreviewed order ${ord.orderReference}`,
          terminalEventType: "RELEASE",
          now,
        });
        if (res.releasedPesewas > BigInt(0) || res.expiredPesewas > BigInt(0)) {
          ordersReleased += 1;
          totalReleasedPesewas += res.releasedPesewas;
          totalExpiredPesewas += res.expiredPesewas;
        }
      },
      { maxWait: 10000, timeout: 20000 }
    );
  }

  return {
    businessId,
    ordersChecked: expiredOrders.length,
    ordersReleased,
    totalReleasedPesewas,
    totalExpiredPesewas,
  };
}
