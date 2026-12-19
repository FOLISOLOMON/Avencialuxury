/**
 * AVENCIA 2.0 — PAYMENT & DEBT LEDGER INTEGRATION SERVICE
 *
 * Implements authoritative payment recording, split-tender checkout payments,
 * customer debt settlements, and double-entry financial ledger postings.
 *
 * Core Responsibilities:
 * 1. Split-tender payment processing for new sales (Cash, MoMo, Bank, Card).
 * 2. Multi-tender or single-tender partial debt settlements.
 * 3. Atomic database transactions with PostgreSQL advisory locking on idempotency keys.
 * 4. Automatic idempotent FinancialEvent creation and JournalTransaction postings:
 *    - SALE_PAYMENT: Dr Tender (1110/1120/1130/1190) / Cr Accounts Receivable (1210)
 *    - DEBT_PAYMENT: Dr Tender (1110/1120/1130/1190) / Cr Accounts Receivable (1210)
 * 5. Strict prevention of overpayment, negative payments, and duplicate revenue recognition.
 */

import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";
import {
  createFinancialEvent,
  createJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";

async function runInTransaction<T>(db: any, fn: (tx: any) => Promise<T>): Promise<T> {
  if (typeof db?.$transaction === "function") {
    return await db.$transaction(fn);
  }
  return await fn(db);
}

export async function getAccountByCode(businessId: string, code: string, client?: any) {
  const db = client || prisma;
  return await db.account.findUnique({
    where: {
      businessId_code: {
        businessId,
        code,
      },
    },
  });
}

export interface SplitTenderItem {
  paymentMethod: PaymentMethod;
  amount: number;
  paymentRef?: string | null;
  notes?: string | null;
}

export interface RecordSalePaymentInput {
  businessId: string;
  saleId: string;
  collectorId?: string | null;
  payments: SplitTenderItem[];
  idempotencyKey?: string | null;
  notes?: string | null;
  autoPostLedger?: boolean;
  isCheckoutPayment?: boolean;
}

export interface RecordDebtSettlementInput {
  businessId: string;
  customerId: string;
  collectorId?: string | null;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentRef?: string | null;
  saleAllocations?: Array<{ saleId: string; amount: number }>;
  idempotencyKey?: string | null;
  notes?: string | null;
  autoPostLedger?: boolean;
}

/**
 * Maps payment tender method to authoritative Asset Account Code in Chart of Accounts.
 * CASH -> 1110 (Cash Drawer)
 * MOBILE_MONEY -> 1120 (MoMo Merchant Wallet)
 * BANK_TRANSFER -> 1130 (Commercial Bank Operating)
 * CARD -> 1130 (Bank/Card Clearing)
 * OTHER -> 1190 (Unclassified Clearing Tender)
 */
export function getTenderAccountCode(method: PaymentMethod): string {
  switch (method) {
    case PaymentMethod.CASH:
      return "1110";
    case PaymentMethod.MOBILE_MONEY:
      return "1120";
    case PaymentMethod.BANK_TRANSFER:
      return "1130";
    case PaymentMethod.CARD:
      return "1130";
    case PaymentMethod.OTHER:
    default:
      return "1190";
  }
}

/**
 * Records one or more payment tenders against an existing Sale, updates balanceDue and amountPaid,
 * and posts compensating journal entries to double-entry ledger.
 */
export async function recordSalePayments(
  input: RecordSalePaymentInput,
  client?: any
) {
  const db = client || prisma;
  if (!client) {
    await ensureDefaultBusiness(input.businessId);
  }

  const { businessId, saleId, collectorId, payments, idempotencyKey, notes, autoPostLedger = true, isCheckoutPayment = false } = input;

  if (!payments || payments.length === 0) {
    throw new Error("Payment Error: At least one payment tender must be provided.");
  }

  // Calculate and sanitize total payment amount
  let totalIncomingPayment = 0;
  for (let i = 0; i < payments.length; i++) {
    const p = payments[i];
    const cleanAmt = Math.round((Number(p.amount) || 0) * 100) / 100;
    if (cleanAmt <= 0) {
      throw new Error(`Payment Error: Tender #${i + 1} (${p.paymentMethod}) must have a positive amount.`);
    }
    totalIncomingPayment = Math.round((totalIncomingPayment + cleanAmt) * 100) / 100;
  }

  const cleanIdemp = idempotencyKey?.trim() || null;

  // 1. Idempotency Check
  if (cleanIdemp) {
    const existingPayment = await db.salePayment.findFirst({
      where: { businessId, idempotencyKey: cleanIdemp },
      include: { financialEvent: true },
    });
    if (existingPayment) {
      return {
        isIdempotentReplay: true,
        saleId: existingPayment.saleId,
        paymentId: existingPayment.id,
        amount: existingPayment.amount.toNumber(),
      };
    }
  }

  // 2. Transactional execution with pessimistic advisory lock
  return await runInTransaction(db, async (tx: any) => {
    if (cleanIdemp) {
      const lockKey = `salepay_idemp:${businessId}:${cleanIdemp}`;
      await acquireFailClosedAdvisoryLock(tx, lockKey);

      const existingInTx = await tx.salePayment.findFirst({
        where: { businessId, idempotencyKey: cleanIdemp },
      });
      if (existingInTx) {
        return {
          isIdempotentReplay: true,
          saleId: existingInTx.saleId,
          paymentId: existingInTx.id,
          amount: existingInTx.amount.toNumber(),
        };
      }
    }

    // Pessimistic advisory lock on sale to prevent concurrent overpayments (fail-closed)
    const saleLockKey = `sale_balance_lock:${businessId}:${saleId}`;
    await acquireFailClosedAdvisoryLock(tx, saleLockKey);

    const sale = await tx.sale.findFirst({
      where: { id: saleId, businessId },
    });

    if (!sale) {
      throw new Error("Payment Error: Sale record not found.");
    }
    if (sale.status === "VOIDED" || sale.status === "REFUNDED") {
      throw new Error(`Payment Error: Cannot record payment against a ${sale.status} sale.`);
    }

    const currentBalanceDue = Number(sale.balanceDue) || 0;
    const currentAmountPaid = Number(sale.amountPaid) || 0;
    const totalSaleAmount = Number(sale.totalAmount) || 0;

    let newBalanceDue = currentBalanceDue;

    if (!isCheckoutPayment) {
      if (currentBalanceDue <= 0) {
        throw new Error("Payment Error: This sale has already been paid in full.");
      }

      if (totalIncomingPayment > currentBalanceDue) {
        throw new Error(
          `Payment Error: Total payment (GH₵${totalIncomingPayment.toFixed(2)}) exceeds remaining balance due (GH₵${currentBalanceDue.toFixed(2)}).`
        );
      }

      const newAmountPaid = Math.round((currentAmountPaid + totalIncomingPayment) * 100) / 100;
      newBalanceDue = Math.max(0, Math.round((totalSaleAmount - newAmountPaid) * 100) / 100);
      const newPaymentStatus = newBalanceDue === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
      const newSaleStatus = newBalanceDue === 0 ? "COMPLETED" : "PARTIAL";

      // Update Sale balance
      await tx.sale.update({
        where: { id: saleId },
        data: {
          amountPaid: new Prisma.Decimal(newAmountPaid),
          balanceDue: new Prisma.Decimal(newBalanceDue),
          paymentStatus: newPaymentStatus,
          status: newSaleStatus,
        },
      });
    } else {
      if (totalIncomingPayment > totalSaleAmount) {
        throw new Error(
          `Payment Error: Checkout payment total (GH₵${totalIncomingPayment.toFixed(2)}) cannot exceed sale total amount (GH₵${totalSaleAmount.toFixed(2)}).`
        );
      }
      if (Math.abs(totalIncomingPayment - currentAmountPaid) > 0.01) {
        throw new Error(
          `Payment Error: Checkout payment tender total (GH₵${totalIncomingPayment.toFixed(2)}) must match sale amountPaid (GH₵${currentAmountPaid.toFixed(2)}).`
        );
      }
    }

    const recordedPayments: any[] = [];
    let financialEvent: any = null;
    let journalTxn: any = null;

    // Create SalePayment rows for each tender
    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      const cleanAmt = Math.round(Number(p.amount) * 100) / 100;
      const tenderIdemp = cleanIdemp ? `${cleanIdemp}_tender_${i}` : null;

      const sp = await tx.salePayment.create({
        data: {
          businessId,
          saleId,
          customerId: sale.customerId || null,
          collectorId: collectorId || null,
          amount: new Prisma.Decimal(cleanAmt),
          paymentMethod: p.paymentMethod,
          paymentRef: p.paymentRef || null,
          idempotencyKey: tenderIdemp,
          notes: p.notes || notes || null,
        },
      });
      recordedPayments.push(sp);
    }

    // 3. Post to Financial Core Ledger if enabled
    if (autoPostLedger) {
      const uniqueAccountCodes = Array.from(
        new Set(["1210", ...payments.map((p) => getTenderAccountCode(p.paymentMethod))])
      );
      const accountByCode = new Map<string, any>();
      if (typeof (tx as any).account?.findMany === "function") {
        const fetchedAccounts = await (tx as any).account.findMany({
          where: { businessId, code: { in: uniqueAccountCodes } },
        });
        for (const acc of fetchedAccounts) {
          accountByCode.set(acc.code, acc);
        }
      }
      const resolveAccount = async (code: string) => {
        if (accountByCode.has(code)) return accountByCode.get(code);
        const acc = await getAccountByCode(businessId, code, tx);
        if (acc) accountByCode.set(code, acc);
        return acc;
      };

      // Find Accounts Receivable (1210)
      const arAccount = await resolveAccount("1210");
      if (!arAccount) {
        throw new Error("Financial Ledger Error: Accounts Receivable account (1210) not provisioned.");
      }

      // Check if primary SALE_CHECKOUT event was created.
      // If sale checkout already recognized revenue, SALE_PAYMENT reduces AR.
      financialEvent = await createFinancialEvent(
        {
          businessId,
          eventType: FinancialEventTypeEnum.SALE_PAYMENT,
          sourceType: "SALE_PAYMENT",
          sourceId: recordedPayments[0].id,
          idempotencyKey: cleanIdemp ? `fe_salepay_${cleanIdemp}` : null,
          metadata: {
            saleId,
            totalPayment: totalIncomingPayment,
            tenders: payments.map((p) => ({ method: p.paymentMethod, amount: p.amount })),
          },
        },
        tx
      );

      // Build Journal Lines:
      // Dr: Tender Asset Accounts (1110/1120/1130/1190)
      // Cr: Accounts Receivable (1210)
      const journalLines: Array<{ accountId: string; debit: number; credit: number; description?: string }> = [];

      for (const p of payments) {
        const tenderCode = getTenderAccountCode(p.paymentMethod);
        const tenderAccount = await resolveAccount(tenderCode);
        if (!tenderAccount) {
          throw new Error(`Financial Ledger Error: Tender account (${tenderCode}) not provisioned.`);
        }
        journalLines.push({
          accountId: tenderAccount.id,
          debit: Math.round(Number(p.amount) * 100) / 100,
          credit: 0,
          description: `Tender collection: ${p.paymentMethod}`,
        });
      }

      // Single balancing credit to Accounts Receivable
      journalLines.push({
        accountId: arAccount.id,
        debit: 0,
        credit: totalIncomingPayment,
        description: `Receivable settlement for Sale #${saleId.slice(-6)}`,
      });

      journalTxn = await createJournalTransaction(
        {
          businessId,
          eventId: financialEvent.id,
          description: `Sale Payment Collection - Sale #${saleId.slice(-6)} (${payments.map((p) => p.paymentMethod).join(", ")})`,
          transactionDate: new Date(),
          postedById: collectorId || undefined,
          autoPost: true,
          lines: journalLines,
        },
        tx
      );

      // Batch-link eventId back to all recorded SalePayment rows in one query
      if (recordedPayments.length > 0) {
        if (typeof (tx as any).salePayment?.updateMany === "function") {
          await tx.salePayment.updateMany({
            where: { id: { in: recordedPayments.map((sp) => sp.id) } },
            data: { eventId: financialEvent.id },
          });
        } else {
          for (const sp of recordedPayments) {
            await tx.salePayment.update({
              where: { id: sp.id },
              data: { eventId: financialEvent.id },
            });
          }
        }
      }
    }

    return {
      isIdempotentReplay: false,
      saleId,
      totalPayment: totalIncomingPayment,
      previousBalanceDue: currentBalanceDue,
      newBalanceDue,
      payments: recordedPayments,
      financialEventId: financialEvent?.id || null,
      journalTransactionId: journalTxn?.id || null,
    };
  });
}

/**
 * Records a customer debt settlement across one or more sales with ledger posting.
 * Supports explicit multi-sale allocation or FIFO fallback.
 */
export async function recordCustomerDebtSettlement(
  input: RecordDebtSettlementInput,
  client?: any
) {
  const db = client || prisma;
  if (!client) {
    await ensureDefaultBusiness(input.businessId);
  }

  const {
    businessId,
    customerId,
    collectorId,
    amount,
    paymentMethod,
    paymentRef,
    saleAllocations,
    idempotencyKey,
    notes,
    autoPostLedger = true,
  } = input;

  const cleanAmount = Math.round((Number(amount) || 0) * 100) / 100;
  if (cleanAmount <= 0) {
    throw new Error("Debt Settlement Error: Payment amount must be greater than zero.");
  }

  const cleanIdemp = idempotencyKey?.trim() || null;

  // 1. Idempotency Check
  if (cleanIdemp) {
    const existing = await db.debtPayment.findUnique({
      where: { idempotencyKey: cleanIdemp },
      include: { customer: true },
    });
    if (existing) {
      return {
        isIdempotentReplay: true,
        debtPaymentId: existing.id,
        amount: existing.amount.toNumber(),
      };
    }
  }

  return await runInTransaction(db, async (tx: any) => {
    if (cleanIdemp) {
      const lockKey = `debt_settle_idemp:${businessId}:${cleanIdemp}`;
      await acquireFailClosedAdvisoryLock(tx, lockKey);

      const existingInTx = await tx.debtPayment.findUnique({
        where: { idempotencyKey: cleanIdemp },
      });
      if (existingInTx) {
        return {
          isIdempotentReplay: true,
          debtPaymentId: existingInTx.id,
          amount: existingInTx.amount.toNumber(),
        };
      }
    }

    // Lock customer debt to prevent concurrent over-settlements (fail-closed)
    const custLockKey = `cust_debt_lock:${businessId}:${customerId}`;
    await acquireFailClosedAdvisoryLock(tx, custLockKey);

    const customer = await tx.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!customer) {
      throw new Error("Debt Settlement Error: Customer not found.");
    }

    // Retrieve active unpaid sales
    const unpaidSales = await tx.sale.findMany({
      where: {
        businessId,
        customerId,
        status: { notIn: ["VOIDED", "REFUNDED"] },
        balanceDue: { gt: 0 },
      },
      orderBy: { saleDate: "asc" },
    });

    const totalOutstanding = Math.round(
      unpaidSales.reduce((sum: number, s: any) => sum + Number(s.balanceDue), 0) * 100
    ) / 100;

    if (totalOutstanding <= 0) {
      throw new Error(`Debt Settlement Error: Customer "${customer.name}" has no outstanding debt.`);
    }

    if (cleanAmount > totalOutstanding) {
      throw new Error(
        `Debt Settlement Error: Payment amount (GH₵${cleanAmount.toFixed(2)}) exceeds total outstanding debt (GH₵${totalOutstanding.toFixed(2)}).`
      );
    }

    const allocationBreakdown: Array<{
      saleId: string;
      amountApplied: number;
      previousBalance: number;
      newBalance: number;
    }> = [];

    let remainingToApply = cleanAmount;

    if (saleAllocations && saleAllocations.length > 0) {
      // Explicit allocations requested
      let allocTotal = 0;
      for (const a of saleAllocations) {
        const aAmt = Math.round((Number(a.amount) || 0) * 100) / 100;
        if (aAmt <= 0) {
          throw new Error("Debt Settlement Error: Allocation amounts must be greater than zero.");
        }
        allocTotal = Math.round((allocTotal + aAmt) * 100) / 100;

        const targetSale = unpaidSales.find((s: any) => s.id === a.saleId);
        if (!targetSale) {
          throw new Error(`Debt Settlement Error: Sale #${a.saleId.slice(-6)} has no outstanding balance.`);
        }
        const targetBal = Number(targetSale.balanceDue);
        if (aAmt > targetBal) {
          throw new Error(
            `Debt Settlement Error: Allocated amount GH₵${aAmt.toFixed(2)} exceeds Sale #${a.saleId.slice(-6)} balance of GH₵${targetBal.toFixed(2)}.`
          );
        }

        const currPaid = Number(targetSale.amountPaid);
        const totalAmt = Number(targetSale.totalAmount);
        const newPaid = Math.round((currPaid + aAmt) * 100) / 100;
        const newBal = Math.max(0, Math.round((totalAmt - newPaid) * 100) / 100);

        await tx.sale.update({
          where: { id: targetSale.id },
          data: {
            amountPaid: new Prisma.Decimal(newPaid),
            balanceDue: new Prisma.Decimal(newBal),
            paymentStatus: newBal === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
            status: newBal === 0 ? "COMPLETED" : "PARTIAL",
          },
        });

        // Record linked SalePayment audit row
        await tx.salePayment.create({
          data: {
            businessId,
            saleId: targetSale.id,
            customerId,
            collectorId: collectorId || null,
            amount: new Prisma.Decimal(aAmt),
            paymentMethod,
            paymentRef: paymentRef || null,
            notes: notes || `Debt settlement from ${customer.name}`,
          },
        });

        allocationBreakdown.push({
          saleId: targetSale.id,
          amountApplied: aAmt,
          previousBalance: targetBal,
          newBalance: newBal,
        });
      }

      if (allocTotal !== cleanAmount) {
        throw new Error(
          `Debt Settlement Error: Sum of allocations (GH₵${allocTotal.toFixed(2)}) does not match payment amount (GH₵${cleanAmount.toFixed(2)}).`
        );
      }
    } else {
      // FIFO allocation across unpaid sales
      for (const sale of unpaidSales) {
        if (remainingToApply <= 0) break;
        const bal = Number(sale.balanceDue);
        const paid = Number(sale.amountPaid);
        const total = Number(sale.totalAmount);

        const applied = Math.min(remainingToApply, bal);
        const newPaid = Math.round((paid + applied) * 100) / 100;
        const newBal = Math.max(0, Math.round((total - newPaid) * 100) / 100);

        await tx.sale.update({
          where: { id: sale.id },
          data: {
            amountPaid: new Prisma.Decimal(newPaid),
            balanceDue: new Prisma.Decimal(newBal),
            paymentStatus: newBal === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
            status: newBal === 0 ? "COMPLETED" : "PARTIAL",
          },
        });

        await tx.salePayment.create({
          data: {
            businessId,
            saleId: sale.id,
            customerId,
            collectorId: collectorId || null,
            amount: new Prisma.Decimal(applied),
            paymentMethod,
            paymentRef: paymentRef || null,
            notes: notes || `FIFO Debt settlement from ${customer.name}`,
          },
        });

        allocationBreakdown.push({
          saleId: sale.id,
          amountApplied: applied,
          previousBalance: bal,
          newBalance: newBal,
        });

        remainingToApply = Math.round((remainingToApply - applied) * 100) / 100;
      }
    }

    // Create authoritative DebtPayment record
    const debtPayment = await tx.debtPayment.create({
      data: {
        businessId,
        customerId,
        collectorId: collectorId || null,
        amount: new Prisma.Decimal(cleanAmount),
        paymentMethod,
        idempotencyKey: cleanIdemp,
        allocationBreakdown: allocationBreakdown as any,
        notes: notes || `Debt settlement from ${customer.name}`,
      },
    });

    let financialEvent: any = null;
    let journalTxn: any = null;

    // 3. Post to Financial Core Ledger if enabled
    if (autoPostLedger) {
      const arAccount = await getAccountByCode(businessId, "1210", tx);
      if (!arAccount) {
        throw new Error("Financial Ledger Error: Accounts Receivable account (1210) not provisioned.");
      }

      const tenderCode = getTenderAccountCode(paymentMethod);
      const tenderAccount = await getAccountByCode(businessId, tenderCode, tx);
      if (!tenderAccount) {
        throw new Error(`Financial Ledger Error: Tender account (${tenderCode}) not provisioned.`);
      }

      financialEvent = await createFinancialEvent(
        {
          businessId,
          eventType: FinancialEventTypeEnum.DEBT_PAYMENT,
          sourceType: "DEBT_PAYMENT",
          sourceId: debtPayment.id,
          idempotencyKey: cleanIdemp ? `fe_debtpay_${cleanIdemp}` : null,
          metadata: {
            customerId,
            amount: cleanAmount,
            paymentMethod,
            allocations: allocationBreakdown,
          },
        },
        tx
      );

      // Balanced journal entry:
      // Dr Tender (1110/1120/1130/1190)
      // Cr Accounts Receivable (1210)
      journalTxn = await createJournalTransaction(
        {
          businessId,
          eventId: financialEvent.id,
          description: `Customer Debt Settlement - ${customer.name} (Ref: ${paymentRef || debtPayment.id.slice(-6)})`,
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

    const newOutstanding = Math.max(0, Math.round((totalOutstanding - cleanAmount) * 100) / 100);

    return {
      isIdempotentReplay: false,
      debtPaymentId: debtPayment.id,
      amount: cleanAmount,
      previousOutstanding: totalOutstanding,
      newOutstanding,
      allocations: allocationBreakdown,
      financialEventId: financialEvent?.id || null,
      journalTransactionId: journalTxn?.id || null,
    };
  });
}
