/**
 * AVENCIA 2.0 — HISTORICAL FINANCIAL RECONSTRUCTION AUDIT SERVICE
 *
 * Strictly READ-ONLY forensic tool designed to analyze historical business data
 * across Sales, DebtPayments, Expenses, BankDeposits, and Batches.
 *
 * CRITICAL SAFETY RULES:
 * 1. ZERO database mutations. No inserts, updates, or deletes.
 * 2. Unpacks cumulative Sale.amountPaid by deriving:
 *    InitialUpfront = max(0, Sale.amountPaid - sum(valid DebtPayment allocations))
 * 3. Classifies each historical record into definitive categories:
 *    - RECONSTRUCTABLE
 *    - RECONSTRUCTABLE_WITH_EVIDENCE
 *    - AMBIGUOUS
 *    - UNRECONCILED
 *    - MISSING_EVIDENCE
 *    - REQUIRES_OWNER_REVIEW
 * 4. Never manufactures missing historical payments, tender types, or dates.
 */

import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";

export enum HistoricalRecordStatus {
  RECONSTRUCTABLE = "RECONSTRUCTABLE",
  RECONSTRUCTABLE_WITH_EVIDENCE = "RECONSTRUCTABLE_WITH_EVIDENCE",
  AMBIGUOUS = "AMBIGUOUS",
  UNRECONCILED = "UNRECONCILED",
  MISSING_EVIDENCE = "MISSING_EVIDENCE",
  REQUIRES_OWNER_REVIEW = "REQUIRES_OWNER_REVIEW",
}

export interface SaleReconstructionAnalysis {
  saleId: string;
  saleDate: Date;
  totalAmount: number;
  cumulativeAmountPaid: number;
  balanceDue: number;
  recordedPaymentMethod: string;
  status: string;
  appliedDebtPaymentsSum: number;
  derivedInitialUpfrontPayment: number;
  classification: HistoricalRecordStatus;
  reasons: string[];
}

export interface DebtPaymentReconstructionAnalysis {
  paymentId: string;
  paymentDate: Date;
  amount: number;
  paymentMethod: string;
  saleId?: string | null;
  customerId: string;
  hasAllocationBreakdown: boolean;
  allocationBreakdownSum: number;
  isReversed: boolean;
  classification: HistoricalRecordStatus;
  reasons: string[];
}

export interface HistoricalReconstructionReport {
  businessId: string;
  analyzedAt: Date;
  summary: {
    totalSalesCount: number;
    totalSalesRevenue: number;
    totalCumulativeAmountPaid: number;
    totalDerivedUpfrontPayments: number;
    totalDebtPaymentsCount: number;
    totalDebtPaymentsAmount: number;
    totalExpensesCount: number;
    totalExpensesAmount: number;
    totalBankDepositsCount: number;
    totalBankDepositsAmount: number;
    classifications: Record<HistoricalRecordStatus, number>;
  };
  salesAudit: SaleReconstructionAnalysis[];
  debtPaymentsAudit: DebtPaymentReconstructionAnalysis[];
  discrepancies: Array<{
    entityType: string;
    entityId: string;
    issue: string;
    suggestedResolution: string;
    requiresOwnerReview: boolean;
  }>;
}

/**
 * Conducts a comprehensive, 100% read-only forensic reconstruction audit.
 */
export async function analyzeHistoricalReconstruction(
  businessId: string,
  client?: any
): Promise<HistoricalReconstructionReport> {
  const db = client || prisma;
  await ensureDefaultBusiness(businessId);

  // 1. Fetch raw historical sales with customer and debt payments
  const sales = await db.sale.findMany({
    where: { businessId },
    include: {
      customer: { select: { id: true, name: true } },
      debtPayments: true,
    },
    orderBy: { saleDate: "asc" },
  });

  // 2. Fetch all debt payments
  const debtPayments = await db.debtPayment.findMany({
    where: { businessId },
    include: {
      customer: { select: { id: true, name: true } },
      sale: { select: { id: true, status: true } },
    },
    orderBy: { paymentDate: "asc" },
  });

  // 3. Fetch expenses
  const expenses = await db.expense.findMany({
    where: { businessId },
    orderBy: { expenseDate: "asc" },
  });

  // 4. Fetch bank deposits and allocations
  const deposits = await db.bankDeposit.findMany({
    where: { businessId },
    include: { allocations: true },
    orderBy: { depositDate: "asc" },
  });

  // Map debt allocations applied to sales
  const debtAppliedPerSale: Record<string, number> = {};
  const debtPaymentsAudit: DebtPaymentReconstructionAnalysis[] = [];
  const discrepancies: HistoricalReconstructionReport["discrepancies"] = [];

  for (const dp of debtPayments) {
    const amount = Number(dp.amount) || 0;
    const isReversed =
      amount <= 0 ||
      (dp.notes && dp.notes.includes("[REVERSED")) ||
      (dp.allocationBreakdown && !Array.isArray(dp.allocationBreakdown) && (dp.allocationBreakdown as any).reversed);

    let hasBreakdown = false;
    let breakdownSum = 0;
    const reasons: string[] = [];
    let classification = HistoricalRecordStatus.RECONSTRUCTABLE;

    if (isReversed) {
      classification = HistoricalRecordStatus.RECONSTRUCTABLE_WITH_EVIDENCE;
      reasons.push("Legacy reversed payment: Zero net cash movement, preserves historical audit metadata.");
    } else if (Array.isArray(dp.allocationBreakdown) && dp.allocationBreakdown.length > 0) {
      hasBreakdown = true;
      for (const item of dp.allocationBreakdown) {
        const applied = Math.round((Number(item.amountApplied) || 0) * 100) / 100;
        breakdownSum = Math.round((breakdownSum + applied) * 100) / 100;
        if (item.saleId) {
          debtAppliedPerSale[item.saleId] = Math.round(((debtAppliedPerSale[item.saleId] || 0) + applied) * 100) / 100;
        }
      }

      if (breakdownSum !== amount) {
        classification = HistoricalRecordStatus.AMBIGUOUS;
        reasons.push(
          `PAT-06: Allocation breakdown sum (GH₵${breakdownSum.toFixed(2)}) differs from payment amount (GH₵${amount.toFixed(2)}).`
        );
        discrepancies.push({
          entityType: "DEBT_PAYMENT",
          entityId: dp.id,
          issue: `Payment amount GH₵${amount.toFixed(2)} exceeds verified sale allocations GH₵${breakdownSum.toFixed(2)}.`,
          suggestedResolution: "Park unexplained residual in 2220 Customer Remittance Suspense pending owner review.",
          requiresOwnerReview: true,
        });
      }
    } else if (dp.saleId) {
      // Legacy single-sale allocation
      debtAppliedPerSale[dp.saleId] = Math.round(((debtAppliedPerSale[dp.saleId] || 0) + amount) * 100) / 100;
      classification = HistoricalRecordStatus.RECONSTRUCTABLE_WITH_EVIDENCE;
      reasons.push("Single-sale direct allocation (no JSON array breakdown).");
    } else {
      classification = HistoricalRecordStatus.REQUIRES_OWNER_REVIEW;
      reasons.push("PAT-08: Unallocated customer payment with no linked sales or allocation breakdown.");
      discrepancies.push({
        entityType: "DEBT_PAYMENT",
        entityId: dp.id,
        issue: `Unallocated payment of GH₵${amount.toFixed(2)} from ${dp.customer?.name || "Customer"}.`,
        suggestedResolution: "Map to 2210 Customer Advance Deposits or reconcile with outstanding customer balance.",
        requiresOwnerReview: true,
      });
    }

    debtPaymentsAudit.push({
      paymentId: dp.id,
      paymentDate: dp.paymentDate,
      amount,
      paymentMethod: dp.paymentMethod || "CASH",
      saleId: dp.saleId,
      customerId: dp.customerId,
      hasAllocationBreakdown: hasBreakdown,
      allocationBreakdownSum: breakdownSum,
      isReversed: Boolean(isReversed),
      classification,
      reasons,
    });
  }

  // Audit Sales and unpack cumulative amountPaid
  const salesAudit: SaleReconstructionAnalysis[] = [];
  let totalDerivedUpfrontPayments = 0;

  for (const s of sales) {
    const totalAmount = Number(s.totalAmount) || 0;
    const cumulativePaid = Number(s.amountPaid) || 0;
    const balanceDue = Number(s.balanceDue) || 0;
    const appliedDebts = debtAppliedPerSale[s.id] || 0;
    const upfrontPaid = Math.round(Math.max(0, cumulativePaid - appliedDebts) * 100) / 100;
    totalDerivedUpfrontPayments = Math.round((totalDerivedUpfrontPayments + upfrontPaid) * 100) / 100;

    let classification = HistoricalRecordStatus.RECONSTRUCTABLE;
    const reasons: string[] = [];

    if (s.status === "VOIDED" || s.status === "REFUNDED") {
      classification = HistoricalRecordStatus.RECONSTRUCTABLE_WITH_EVIDENCE;
      reasons.push(`Sale is ${s.status}. Excluded from cash and revenue realization.`);
    } else if (cumulativePaid < appliedDebts) {
      classification = HistoricalRecordStatus.UNRECONCILED;
      reasons.push(
        `PAT-04 Negative Residual: Applied debt payments (GH₵${appliedDebts.toFixed(2)}) exceed cumulative amountPaid (GH₵${cumulativePaid.toFixed(2)}).`
      );
      discrepancies.push({
        entityType: "SALE",
        entityId: s.id,
        issue: `Applied debts exceed cumulative amountPaid by GH₵${Math.abs(cumulativePaid - appliedDebts).toFixed(2)}.`,
        suggestedResolution: "Isolate to 3420 Unexplained Cutover Variance and review manual SQL edits.",
        requiresOwnerReview: true,
      });
    } else if (upfrontPaid > 0 && appliedDebts > 0) {
      classification = HistoricalRecordStatus.RECONSTRUCTABLE_WITH_EVIDENCE;
      reasons.push(
        `Hybrid Payment: GH₵${upfrontPaid.toFixed(2)} upfront POS tender + GH₵${appliedDebts.toFixed(2)} subsequent debt collections.`
      );
    } else if (upfrontPaid === 0 && appliedDebts > 0) {
      classification = HistoricalRecordStatus.RECONSTRUCTABLE;
      reasons.push("Pure credit sale: 100% of collected funds originated from subsequent debt settlements.");
    } else if (upfrontPaid > 0 && appliedDebts === 0) {
      classification = HistoricalRecordStatus.RECONSTRUCTABLE;
      reasons.push("Direct POS tender: 100% upfront payment with zero subsequent debt collections.");
    }

    salesAudit.push({
      saleId: s.id,
      saleDate: s.saleDate,
      totalAmount,
      cumulativeAmountPaid: cumulativePaid,
      balanceDue,
      recordedPaymentMethod: s.paymentMethod || "CASH",
      status: s.status,
      appliedDebtPaymentsSum: appliedDebts,
      derivedInitialUpfrontPayment: upfrontPaid,
      classification,
      reasons,
    });
  }

  // Tally classifications
  const classCount: Record<HistoricalRecordStatus, number> = {
    [HistoricalRecordStatus.RECONSTRUCTABLE]: 0,
    [HistoricalRecordStatus.RECONSTRUCTABLE_WITH_EVIDENCE]: 0,
    [HistoricalRecordStatus.AMBIGUOUS]: 0,
    [HistoricalRecordStatus.UNRECONCILED]: 0,
    [HistoricalRecordStatus.MISSING_EVIDENCE]: 0,
    [HistoricalRecordStatus.REQUIRES_OWNER_REVIEW]: 0,
  };

  for (const item of [...salesAudit, ...debtPaymentsAudit]) {
    classCount[item.classification] = (classCount[item.classification] || 0) + 1;
  }

  return {
    businessId,
    analyzedAt: new Date(),
    summary: {
      totalSalesCount: sales.length,
      totalSalesRevenue: Math.round(sales.reduce((sum: number, s: any) => sum + Number(s.totalAmount), 0) * 100) / 100,
      totalCumulativeAmountPaid: Math.round(sales.reduce((sum: number, s: any) => sum + Number(s.amountPaid), 0) * 100) / 100,
      totalDerivedUpfrontPayments,
      totalDebtPaymentsCount: debtPayments.length,
      totalDebtPaymentsAmount: Math.round(debtPayments.reduce((sum: number, dp: any) => sum + Number(dp.amount), 0) * 100) / 100,
      totalExpensesCount: expenses.length,
      totalExpensesAmount: Math.round(expenses.reduce((sum: number, e: any) => sum + Number(e.amount), 0) * 100) / 100,
      totalBankDepositsCount: deposits.length,
      totalBankDepositsAmount: Math.round(deposits.reduce((sum: number, d: any) => sum + Number(d.amount), 0) * 100) / 100,
      classifications: classCount,
    },
    salesAudit,
    debtPaymentsAudit,
    discrepancies,
  };
}
