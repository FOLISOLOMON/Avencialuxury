import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { Prisma, PaymentMethod, PaymentStatus } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { logAudit } from "./audit";
import {
  createFinancialEvent,
  createJournalTransaction,
  reverseJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";
import {
  getTenderAccountCode,
  getAccountByCode,
} from "./payment-ledger-integration";

export interface ReverseDebtPaymentInput {
  businessId: string;
  paymentId: string;
  reviewerId?: string | null;
  reason: string;
}

export function isDebtPaymentReversed(dp: {
  amount?: Prisma.Decimal | number | null;
  notes?: string | null;
  allocationBreakdown?: any;
}): boolean {
  const numAmt =
    typeof dp.amount === "number"
      ? dp.amount
      : dp.amount && typeof (dp.amount as any).toNumber === "function"
      ? (dp.amount as any).toNumber()
      : Number(dp.amount || 0);
  if (numAmt <= 0) return true;
  if (dp.notes && dp.notes.includes("[REVERSED")) return true;
  if (
    dp.allocationBreakdown &&
    !Array.isArray(dp.allocationBreakdown) &&
    dp.allocationBreakdown.reversed === true
  ) {
    return true;
  }
  return false;
}

export interface RecordDebtPaymentInput {
  businessId: string;
  collectorId?: string | null;
  customerId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  notes?: string | null;
  saleId?: string | null;
  idempotencyKey?: string | null;
}

export async function emitCustomerDebtCreated(params: {
  businessId: string;
  customerId: string;
  saleId: string;
  amount: number;
}) {
  try {
    await automationEngine.emit({
      eventType: BusinessEventType.CUSTOMER_DEBT_CREATED,
      businessId: params.businessId,
      entityType: "CUSTOMER",
      entityId: params.customerId,
      dedupeKey: `CUSTOMER_DEBT_CREATED:${params.saleId}`,
      metadata: {
        saleId: params.saleId,
        customerId: params.customerId,
        amount: params.amount,
      },
    });
  } catch (err) {
    console.error("Failed to emit CUSTOMER_DEBT_CREATED event:", err);
  }
}

/**
 * Previews payment allocation across a customer's outstanding debts.
 * Used to show an allocation breakdown before finalizing payment.
 */
export async function previewDebtPaymentAllocation(params: {
  businessId: string;
  customerId: string;
  amount: number;
  saleId?: string | null;
}) {
  await ensureDefaultBusiness(params.businessId);

  const unpaidSales = await prisma.sale.findMany({
    where: {
      businessId: params.businessId,
      customerId: params.customerId,
      status: { notIn: ["VOIDED", "REFUNDED"] },
      paymentStatus: { in: [PaymentStatus.PARTIAL, PaymentStatus.UNPAID] },
      balanceDue: { gt: 0 },
    },
    orderBy: { saleDate: "asc" },
  });

  // Sort: specified sale first, then oldest first
  const sortedSales = [...unpaidSales].sort((a, b) => {
    if (params.saleId) {
      if (a.id === params.saleId) return -1;
      if (b.id === params.saleId) return 1;
    }
    return new Date(a.saleDate).getTime() - new Date(b.saleDate).getTime();
  });

  const totalOutstanding = Math.round(
    unpaidSales.reduce((sum, s) => sum + s.balanceDue.toNumber(), 0) * 100
  ) / 100;

  let remaining = Math.round(params.amount * 100) / 100;
  const allocations: Array<{
    saleId: string;
    saleDate: Date;
    previousBalance: number;
    allocatedAmount: number;
    remainingBalance: number;
  }> = [];

  for (const sale of sortedSales) {
    if (remaining <= 0) break;
    const balance = sale.balanceDue.toNumber();
    const applyAmount = Math.min(remaining, balance);
    const newBalance = Math.max(0, Math.round((balance - applyAmount) * 100) / 100);

    allocations.push({
      saleId: sale.id,
      saleDate: sale.saleDate,
      previousBalance: balance,
      allocatedAmount: applyAmount,
      remainingBalance: newBalance,
    });

    remaining = Math.round((remaining - applyAmount) * 100) / 100;
  }

  return {
    totalOutstanding,
    paymentAmount: params.amount,
    allocations,
    remainingUnallocated: remaining,
  };
}

export async function recordDebtPayment(input: RecordDebtPaymentInput) {
  await ensureDefaultBusiness(input.businessId);

  const { businessId, collectorId, customerId, amount, paymentMethod, notes, saleId, idempotencyKey } = input;

  if (amount <= 0) {
    throw new Error("Payment amount must be greater than 0");
  }

  // 1. Idempotency Check: Return existing payment if idempotencyKey was already processed
  const cleanIdempotencyKey = idempotencyKey && idempotencyKey.trim() ? idempotencyKey.trim() : null;
  if (cleanIdempotencyKey) {
    const existingPayment = await prisma.debtPayment.findUnique({
      where: { idempotencyKey: cleanIdempotencyKey },
      include: {
        customer: true,
        collector: { select: { id: true, name: true, email: true } },
      },
    });
    if (existingPayment) {
      if (existingPayment.businessId !== businessId) {
        throw new Error("Idempotency key conflict across business boundaries.");
      }
      return {
        debtPayment: existingPayment,
        allocationBreakdown: Array.isArray(existingPayment.allocationBreakdown)
          ? existingPayment.allocationBreakdown
          : [],
        previousBalance: 0,
        isIdempotentReplay: true,
      };
    }
  }

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, businessId },
  });

  if (!customer) {
    throw new Error("Customer not found");
  }

  const cleanAmount = Math.round(amount * 100) / 100;

  // 2. Interactive Database Transaction with Concurrency Control
  const result = await prisma.$transaction(
    async (tx) => {
      if (cleanIdempotencyKey) {
        if (typeof (tx as any).$queryRaw === "function") {
          const lockKey = `debt_idemp:${businessId}:${cleanIdempotencyKey}`;
          await (tx as any).$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
        }

        const existingInTx = await tx.debtPayment.findUnique({
          where: { idempotencyKey: cleanIdempotencyKey },
          include: {
            customer: true,
            collector: { select: { id: true, name: true, email: true } },
          },
        });
        if (existingInTx) {
          if (existingInTx.businessId !== businessId) {
            throw new Error("Idempotency key conflict across business boundaries.");
          }
          return {
            debtPayment: existingInTx,
            allocationBreakdown: Array.isArray(existingInTx.allocationBreakdown)
              ? (existingInTx.allocationBreakdown as any)
              : [],
            previousBalance: 0,
            isIdempotentReplay: true,
          };
        }
      }

      // Customer-scoped advisory lock serializes concurrent debt payments against the same customer
      if (typeof (tx as any).$queryRaw === "function") {
        const custLockKey = `debt_customer:${businessId}:${customerId}`;
        await (tx as any).$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${custLockKey}))::text`;
      }
      // Re-fetch all unpaid/partial sales inside the transaction
      const unpaidSales = await tx.sale.findMany({
        where: {
          businessId,
          customerId,
          status: { notIn: ["VOIDED", "REFUNDED"] },
          paymentStatus: { in: [PaymentStatus.PARTIAL, PaymentStatus.UNPAID] },
          balanceDue: { gt: 0 },
        },
        orderBy: { saleDate: "asc" },
      });

      const totalOutstanding = Math.round(
        unpaidSales.reduce((sum, s) => sum + s.balanceDue.toNumber(), 0) * 100
      ) / 100;

      if (totalOutstanding <= 0) {
        throw new Error(`${customer.name} has no outstanding debt to settle.`);
      }

      if (cleanAmount > totalOutstanding) {
        throw new Error(
          `Payment amount (GH₵${cleanAmount.toFixed(2)}) cannot exceed the outstanding debt of GH₵${totalOutstanding.toFixed(2)}.`
        );
      }

      // Sort: specified sale first, then oldest first
      const sortedSales = [...unpaidSales].sort((a, b) => {
        if (saleId) {
          if (a.id === saleId) return -1;
          if (b.id === saleId) return 1;
        }
        return new Date(a.saleDate).getTime() - new Date(b.saleDate).getTime();
      });

      let remainingPaymentToApply = cleanAmount;
      const allocationBreakdown: Array<{
        saleId: string;
        amountApplied: number;
        previousBalance: number;
        newBalance: number;
        newPaid: number;
        newPaymentStatus: PaymentStatus;
        newSaleStatus: "COMPLETED" | "PARTIAL";
      }> = [];

      for (const sale of sortedSales) {
        if (remainingPaymentToApply <= 0) break;

        const currentBalance = sale.balanceDue.toNumber();
        const currentPaid = sale.amountPaid.toNumber();
        const totalSaleAmount = sale.totalAmount.toNumber();

        if (currentBalance <= 0) continue;

        const applyAmount = Math.min(remainingPaymentToApply, currentBalance);
        const newPaid = Math.round((currentPaid + applyAmount) * 100) / 100;
        const newBalance = Math.max(0, Math.round((totalSaleAmount - newPaid) * 100) / 100);
        const newPaymentStatus = newBalance === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
        const newSaleStatus: "COMPLETED" | "PARTIAL" = newBalance === 0 ? "COMPLETED" : "PARTIAL";

        allocationBreakdown.push({
          saleId: sale.id,
          amountApplied: applyAmount,
          previousBalance: currentBalance,
          newBalance,
          newPaid,
          newPaymentStatus,
          newSaleStatus,
        });

        remainingPaymentToApply = Math.round((remainingPaymentToApply - applyAmount) * 100) / 100;
      }

      // Record DebtPayment first so paired SalePayment rows carry explicit debtPaymentId linkage
      const debtPayment = await tx.debtPayment.create({
        data: {
          businessId,
          customerId,
          collectorId: collectorId || null,
          saleId: saleId || null,
          amount: new Prisma.Decimal(cleanAmount),
          paymentMethod,
          idempotencyKey: cleanIdempotencyKey,
          allocationBreakdown: allocationBreakdown.map(
            ({ saleId: sId, amountApplied, previousBalance, newBalance }) => ({
              saleId: sId,
              amountApplied,
              previousBalance,
              newBalance,
            })
          ) as any,
          notes: notes || `Debt repayment from ${customer.name}`,
        },
        include: {
          customer: true,
          collector: { select: { id: true, name: true, email: true } },
        },
      });

      for (const alloc of allocationBreakdown) {
        await tx.sale.update({
          where: { id: alloc.saleId },
          data: {
            amountPaid: new Prisma.Decimal(alloc.newPaid),
            balanceDue: new Prisma.Decimal(alloc.newBalance),
            paymentStatus: alloc.newPaymentStatus,
            status: alloc.newSaleStatus,
          },
        });

        await (tx as any).salePayment.create({
          data: {
            businessId,
            saleId: alloc.saleId,
            customerId,
            collectorId: collectorId || null,
            debtPaymentId: debtPayment.id,
            paymentRef: `DEBT:${debtPayment.id}`,
            amount: new Prisma.Decimal(alloc.amountApplied),
            paymentMethod,
            notes: notes || `Debt repayment from ${customer.name}`,
          },
        });
      }

      // Post to Double-Entry Financial Core Ledger
      try {
        const arAccount = await getAccountByCode(businessId, "1210", tx);
        const tenderCode = getTenderAccountCode(paymentMethod);
        const tenderAccount = await getAccountByCode(businessId, tenderCode, tx);

        if (arAccount && tenderAccount) {
          const financialEvent = await createFinancialEvent(
            {
              businessId,
              eventType: FinancialEventTypeEnum.DEBT_PAYMENT,
              sourceType: "DEBT_PAYMENT",
              sourceId: debtPayment.id,
              idempotencyKey: cleanIdempotencyKey ? `fe_dp_${cleanIdempotencyKey}` : null,
              metadata: {
                customerId,
                amount: cleanAmount,
                paymentMethod,
                allocations: allocationBreakdown,
              },
            },
            tx
          );

          await createJournalTransaction(
            {
              businessId,
              eventId: financialEvent.id,
              description: `Customer Debt Settlement - ${customer.name}`,
              transactionDate: new Date(),
              postedById: collectorId || undefined,
              autoPost: true,
              lines: [
                {
                  accountId: tenderAccount.id,
                  debit: cleanAmount,
                  credit: 0,
                  description: `Debt tender collected: ${paymentMethod}`,
                },
                {
                  accountId: arAccount.id,
                  debit: 0,
                  credit: cleanAmount,
                  description: `Receivable reduction for ${customer.name}`,
                },
              ],
            },
            tx
          );
        }
      } catch (ledgerErr: any) {
        // Rollback entire debt transaction if financial posting fails
        throw new Error(`Debt Payment Ledger Integration Error: ${ledgerErr?.message || ledgerErr}`);
      }

      return { debtPayment, allocationBreakdown, previousBalance: totalOutstanding, isIdempotentReplay: false };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  if (result.isIdempotentReplay) {
    return result;
  }

  const activeSalesAfter = await prisma.sale.findMany({
    where: { businessId, customerId, status: { notIn: ["VOIDED", "REFUNDED"] } },
    select: { balanceDue: true },
  });
  const newBalance = Math.round(
    activeSalesAfter.reduce((sum, s) => sum + s.balanceDue.toNumber(), 0) * 100
  ) / 100;

  // Issue referral rewards for any attributed sales newly settled to PAID
  try {
    const { issueReferralRewardForSale } = await import("@/lib/marketing/referrals");
    for (const alloc of result.allocationBreakdown) {
      if (alloc.newBalance === 0) {
        await issueReferralRewardForSale(businessId, alloc.saleId, collectorId || null);
      }
    }
  } catch (err) {
    console.error("Failed to evaluate referral reward after debt settlement:", err);
  }

  // Log Audit Entry
  await logAudit({
    businessId,
    userId: collectorId,
    action: "PAYMENT_RECORDED",
    entityType: "DEBT_PAYMENT",
    entityId: result.debtPayment.id,
    details: {
      customerId,
      amount: cleanAmount,
      previousBalance: result.previousBalance,
      newBalance,
      allocationsCount: result.allocationBreakdown.length,
      idempotencyKey,
    },
  });

  try {
    await createNotification({
      businessId: input.businessId,
      type: "DEBT_PAYMENT_RECEIVED",
      category: "CUSTOMERS",
      severity: "SUCCESS",
      title: "Debt Payment Received",
      message: `Received GH₵${amount.toFixed(2)} debt payment from ${customer.name}.`,
      actionLabel: "View Debtors",
      actionUrl: "/customers",
      entityType: "CUSTOMER",
      entityId: customer.id,
    });

    await automationEngine.emit({
      eventType: BusinessEventType.CUSTOMER_PAYMENT_RECEIVED,
      businessId: input.businessId,
      entityType: "CUSTOMER",
      entityId: customer.id,
      dedupeKey: `CUSTOMER_PAYMENT_RECEIVED:${result.debtPayment.id}`,
      metadata: {
        paymentId: result.debtPayment.id,
        customerId: customer.id,
        customerName: customer.name,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        remainingBalance: newBalance,
      },
    });

    if (result.previousBalance > 0 && newBalance === 0) {
      await createNotification({
        businessId: input.businessId,
        type: "DEBT_SETTLED",
        category: "CUSTOMERS",
        severity: "SUCCESS",
        title: "Debt Fully Settled",
        message: `${customer.name} has fully settled their outstanding balance.`,
        actionLabel: "View Customer",
        actionUrl: `/customers?id=${customer.id}`,
        entityType: "CUSTOMER",
        entityId: customer.id,
        dedupeKey: `DEBT_SETTLED:${customer.id}:${result.debtPayment.id}`,
      });

      await automationEngine.emit({
        eventType: BusinessEventType.DEBT_SETTLED,
        businessId: input.businessId,
        entityType: "CUSTOMER",
        entityId: customer.id,
        dedupeKey: `DEBT_SETTLED:${customer.id}:${result.debtPayment.id}`,
        metadata: {
          customerId: customer.id,
          customerName: customer.name,
          previousBalance: result.previousBalance,
          newBalance: 0,
        },
      });
    }
  } catch (err) {
    console.error("Failed to trigger debt payment notification/event:", err);
  }

  return result;
}

/**
 * Auditable Owner-Only Debt Payment Reversal.
 *
 * Atomically restores `amountPaid`, `balanceDue`, `paymentStatus`, and `status` across all
 * affected sales (single-sale or multi-sale FIFO), preserves the historical DebtPayment record
 * with amount = 0 and a complete reversal snapshot in `allocationBreakdown` and `notes`,
 * prevents repeated reversals, blocks reversal if already locked in a BankDeposit allocation,
 * and records an immutable AuditLog entry.
 */
export async function reverseDebtPayment(input: ReverseDebtPaymentInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.paymentId || !input.paymentId.trim()) {
    throw new Error("Debt payment ID is required");
  }
  if (!input.reason || !input.reason.trim()) {
    throw new Error("A reversal reason is required for financial accountability");
  }

  const cleanReason = input.reason.trim();

  const reversalResult = await prisma.$transaction(
    async (tx) => {
      // Concurrency hardening (Phase 2B.3.4): Acquire a transaction-scoped PostgreSQL advisory lock
      // keyed on tenant + paymentId to serialize concurrent reversal attempts on the same payment.
      // pg_advisory_xact_lock automatically releases when the transaction commits or rolls back.
      // Fail-closed enforcement: lock acquisition is mandatory and must not be swallowed.
      const lockKey = `debt_rev:${input.businessId}:${input.paymentId.trim()}`;
      if (typeof (tx as any).$queryRaw === "function") {
        await (tx as any).$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
      } else {
        throw new Error(
          "Transaction client does not support raw queries required for advisory locking"
        );
      }

      const payment = await tx.debtPayment.findFirst({
        where: {
          id: input.paymentId.trim(),
          businessId: input.businessId,
        },
        include: {
          customer: true,
        },
      });

      if (!payment) {
        throw new Error("Debt payment record not found");
      }

      if (isDebtPaymentReversed(payment)) {
        throw new Error("This debt payment has already been reversed");
      }

      // Check if this debt payment was already allocated to a recorded BankDeposit
      try {
        const depositAllocs = await (tx as any).depositAllocation.count({
          where: {
            businessId: input.businessId,
            collectionType: "DEBT_PAYMENT",
            collectionId: payment.id,
          },
        });
        if (depositAllocs > 0) {
          throw new Error(
            "Cannot reverse this debt payment because its funds have already been allocated to a recorded Bank Deposit."
          );
        }
      } catch (err: any) {
        if (err?.message?.includes("recorded Bank Deposit")) {
          throw err;
        }
        // Ignore if DepositAllocation table is not present
      }

      const originalAmount = payment.amount.toNumber();
      const rawBreakdown = payment.allocationBreakdown;
      const allocationsToReverse: Array<{ saleId: string; amountApplied: number }> = [];

      if (Array.isArray(rawBreakdown) && rawBreakdown.length > 0) {
        for (const entry of rawBreakdown as any[]) {
          if (entry && entry.saleId && Number(entry.amountApplied) > 0) {
            allocationsToReverse.push({
              saleId: String(entry.saleId),
              amountApplied: Math.round(Number(entry.amountApplied) * 100) / 100,
            });
          }
        }
      } else if (payment.saleId) {
        allocationsToReverse.push({
          saleId: payment.saleId,
          amountApplied: originalAmount,
        });
      } else {
        // Fallback if legacy record had neither saleId nor breakdown:
        // reverse against most recently paid customer sales
        const customerSales = await tx.sale.findMany({
          where: {
            businessId: input.businessId,
            customerId: payment.customerId,
            status: { notIn: ["VOIDED", "REFUNDED"] },
            amountPaid: { gt: 0 },
          },
          orderBy: { saleDate: "desc" },
        });

        let rem = originalAmount;
        for (const s of customerSales) {
          if (rem <= 0) break;
          const paid = s.amountPaid.toNumber();
          const rev = Math.min(rem, paid);
          if (rev > 0) {
            allocationsToReverse.push({ saleId: s.id, amountApplied: rev });
            rem = Math.round((rem - rev) * 100) / 100;
          }
        }
      }

      const restoredSales: Array<{
        saleId: string;
        amountReversed: number;
        previousBalanceDue: number;
        restoredBalanceDue: number;
      }> = [];

      for (const item of allocationsToReverse) {
        const sale = await tx.sale.findFirst({
          where: { id: item.saleId, businessId: input.businessId },
        });
        if (!sale) continue;

        const currentPaid = sale.amountPaid.toNumber();
        const currentBalance = sale.balanceDue.toNumber();
        const totalSaleAmount = sale.totalAmount.toNumber();

        const newPaid = Math.max(0, Math.round((currentPaid - item.amountApplied) * 100) / 100);
        const newBalance = Math.max(0, Math.round((totalSaleAmount - newPaid) * 100) / 100);

        const newPaymentStatus: PaymentStatus =
          newBalance === 0
            ? PaymentStatus.PAID
            : newPaid > 0
            ? PaymentStatus.PARTIAL
            : PaymentStatus.UNPAID;

        const newSaleStatus =
          sale.status === "VOIDED" || sale.status === "REFUNDED"
            ? sale.status
            : newBalance === 0
            ? "COMPLETED"
            : newPaid > 0
            ? "PARTIAL"
            : "UNPAID";

        await tx.sale.update({
          where: { id: sale.id },
          data: {
            amountPaid: new Prisma.Decimal(newPaid),
            balanceDue: new Prisma.Decimal(newBalance),
            paymentStatus: newPaymentStatus,
            status: newSaleStatus,
          },
        });

        restoredSales.push({
          saleId: sale.id,
          amountReversed: item.amountApplied,
          previousBalanceDue: currentBalance,
          restoredBalanceDue: newBalance,
        });
      }

      // Mark linked SalePayment allocation records as voided
      try {
        await (tx as any).salePayment.updateMany({
          where: {
            businessId: input.businessId,
            customerId: payment.customerId,
            saleId: { in: allocationsToReverse.map((a) => a.saleId) },
            notes: { contains: payment.id },
            isVoided: false,
          },
          data: {
            isVoided: true,
            voidReason: cleanReason,
          },
        });
      } catch {
        // Ignore if SalePayment model is mocked or not present
      }

      // Compensating Journal Reversal in Financial Core Ledger
      let reversalTransaction: any = null;
      try {
        // Locate original FinancialEvent and posted JournalTransaction
        const originalEvent = await tx.financialEvent.findFirst({
          where: {
            businessId: input.businessId,
            sourceType: "DEBT_PAYMENT",
            sourceId: payment.id,
          },
          include: {
            journalTransactions: {
              where: { status: "POSTED" },
              include: { entries: true },
            },
          },
        });

        if (originalEvent && originalEvent.journalTransactions.length > 0) {
          const originalTxn = originalEvent.journalTransactions[0];
          const revResult = await reverseJournalTransaction(
            {
              businessId: input.businessId,
              transactionId: originalTxn.id,
              reason: `Operational debt reversal: ${cleanReason}`,
              reversedById: input.reviewerId || undefined,
            },
            tx
          );
          reversalTransaction = revResult.reversalTransaction;
        }
      } catch (ledgerErr: any) {
        throw new Error(`Debt Payment Reversal Ledger Alignment Error: ${ledgerErr?.message || ledgerErr}`);
      }

      const reversalMetadata = {
        reversed: true,
        originalAmount,
        reversedAt: new Date().toISOString(),
        reversedById: input.reviewerId || null,
        reversalReason: cleanReason,
        originalAllocations: allocationsToReverse,
        restoredSales,
        reversalTransactionId: reversalTransaction?.id || null,
      };

      const reversalStamp = `[REVERSED ${new Date().toISOString().slice(0, 10)}: ${cleanReason} | Original: GH₵${originalAmount.toFixed(2)}]`;
      const updatedNotes = `${reversalStamp} ${payment.notes || ""}`.trim();

      const updatedPayment = await tx.debtPayment.update({
        where: { id: payment.id },
        data: {
          amount: new Prisma.Decimal(0),
          allocationBreakdown: reversalMetadata as any,
          notes: updatedNotes,
        },
        include: {
          customer: true,
          collector: { select: { id: true, name: true, email: true } },
        },
      });

      return {
        debtPayment: updatedPayment,
        originalAmount,
        restoredSales,
      };
    },
    { maxWait: 10000, timeout: 20000 }
  );

  await logAudit({
    businessId: input.businessId,
    userId: input.reviewerId || null,
    action: "DEBT_PAYMENT_REVERSED",
    entityType: "DEBT_PAYMENT",
    entityId: reversalResult.debtPayment.id,
    details: {
      customerId: reversalResult.debtPayment.customerId,
      customerName: reversalResult.debtPayment.customer.name,
      originalAmount: reversalResult.originalAmount,
      reason: cleanReason,
      restoredSales: reversalResult.restoredSales,
    },
  });

  try {
    const { reverseReferralRewardForSale } = await import("@/lib/marketing/referrals");
    for (const rs of reversalResult.restoredSales) {
      if (rs.restoredBalanceDue > 0) {
        await reverseReferralRewardForSale(
          input.businessId,
          rs.saleId,
          `Debt payment reversed: ${cleanReason}`,
          input.reviewerId || null
        );
      }
    }
  } catch (err) {
    console.error("Failed to reverse referral reward after debt reversal:", err);
  }

  return reversalResult;
}

export async function getDebtorsList(businessId: string) {
  await ensureDefaultBusiness(businessId);

  const debtors = await prisma.customer.findMany({
    where: {
      businessId,
      sales: {
        some: {
          status: { notIn: ["VOIDED", "REFUNDED"] },
          paymentStatus: { in: [PaymentStatus.PARTIAL, PaymentStatus.UNPAID] },
        },
      },
    },
    include: {
      sales: {
        where: {
          status: { notIn: ["VOIDED", "REFUNDED"] },
          paymentStatus: { in: [PaymentStatus.PARTIAL, PaymentStatus.UNPAID] },
        },
        orderBy: { saleDate: "desc" },
      },
      debtPayments: {
        orderBy: { paymentDate: "desc" },
      },
    },
  });

  return debtors.map((d) => {
    const totalOutstandingDebt = d.sales.reduce((sum, s) => sum + s.balanceDue.toNumber(), 0);
    const unpaidSalesCount = d.sales.length;

    return {
      ...d,
      totalOutstandingDebt,
      unpaidSalesCount,
    };
  });
}

export interface DebtDashboardSummary {
  totalOutstandingDebt: number;
  debtorsCount: number;
  totalUnpaidSalesCount: number;
  dueToday: {
    count: number;
    amount: number;
  };
  upcoming: {
    count: number;
    amount: number;
  };
  overdue: {
    count: number;
    amount: number;
    customerCount: number;
  };
  noDueDate: {
    count: number;
    amount: number;
  };
  items: Array<{
    saleId: string;
    saleDate: string;
    dueDate: string | null;
    totalAmount: number;
    amountPaid: number;
    balanceDue: number;
    customerId: string | null;
    customerName: string;
    customerPhone: string | null;
    status: "OVERDUE" | "DUE_TODAY" | "UPCOMING" | "NO_DUE_DATE";
    daysDifference: number | null;
  }>;
}

export async function getDebtDashboardSummary(businessId: string): Promise<DebtDashboardSummary> {
  await ensureDefaultBusiness(businessId);

  const activeUnpaidSales = await prisma.sale.findMany({
    where: {
      businessId,
      status: { notIn: ["VOIDED", "REFUNDED"] },
      paymentStatus: { in: [PaymentStatus.PARTIAL, PaymentStatus.UNPAID] },
    },
    include: {
      customer: {
        select: {
          id: true,
          name: true,
          phone: true,
        },
      },
    },
    orderBy: [{ dueDate: "asc" }, { saleDate: "desc" }],
  });

  const now = new Date();
  const todayYMD = now.toISOString().slice(0, 10);
  const nowMs = new Date(todayYMD).getTime();

  let totalOutstandingDebt = 0;
  const debtorIds = new Set<string>();
  const overdueDebtorIds = new Set<string>();

  let dueTodayCount = 0;
  let dueTodayAmount = 0;

  let upcomingCount = 0;
  let upcomingAmount = 0;

  let overdueCount = 0;
  let overdueAmount = 0;

  let noDueDateCount = 0;
  let noDueDateAmount = 0;

  const items: DebtDashboardSummary["items"] = [];

  for (const s of activeUnpaidSales) {
    const balance = s.balanceDue.toNumber();
    if (balance <= 0) continue;

    totalOutstandingDebt += balance;
    if (s.customerId) debtorIds.add(s.customerId);

    let status: "OVERDUE" | "DUE_TODAY" | "UPCOMING" | "NO_DUE_DATE" = "NO_DUE_DATE";
    let daysDiff: number | null = null;

    if (s.dueDate) {
      const dueYMD = s.dueDate.toISOString().slice(0, 10);
      const dueMs = new Date(dueYMD).getTime();
      daysDiff = Math.round((dueMs - nowMs) / (1000 * 60 * 60 * 24));

      if (daysDiff < 0) {
        status = "OVERDUE";
        overdueCount++;
        overdueAmount += balance;
        if (s.customerId) overdueDebtorIds.add(s.customerId);
      } else if (daysDiff === 0) {
        status = "DUE_TODAY";
        dueTodayCount++;
        dueTodayAmount += balance;
      } else {
        status = "UPCOMING";
        upcomingCount++;
        upcomingAmount += balance;
      }
    } else {
      status = "NO_DUE_DATE";
      noDueDateCount++;
      noDueDateAmount += balance;
    }

    items.push({
      saleId: s.id,
      saleDate: s.saleDate.toISOString(),
      dueDate: s.dueDate ? s.dueDate.toISOString() : null,
      totalAmount: s.totalAmount.toNumber(),
      amountPaid: s.amountPaid.toNumber(),
      balanceDue: balance,
      customerId: s.customerId,
      customerName: s.customer?.name || "Walk-in Client",
      customerPhone: s.customer?.phone || null,
      status,
      daysDifference: daysDiff,
    });
  }

  return {
    totalOutstandingDebt: Math.round(totalOutstandingDebt * 100) / 100,
    debtorsCount: debtorIds.size,
    totalUnpaidSalesCount: items.length,
    dueToday: {
      count: dueTodayCount,
      amount: Math.round(dueTodayAmount * 100) / 100,
    },
    upcoming: {
      count: upcomingCount,
      amount: Math.round(upcomingAmount * 100) / 100,
    },
    overdue: {
      count: overdueCount,
      amount: Math.round(overdueAmount * 100) / 100,
      customerCount: overdueDebtorIds.size,
    },
    noDueDate: {
      count: noDueDateCount,
      amount: Math.round(noDueDateAmount * 100) / 100,
    },
    items,
  };
}
