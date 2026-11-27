/**
 * AVENCIA 2.0 — FINANCIAL RECONCILIATION PRIMITIVES
 *
 * Implements non-destructive audit and reconciliation utilities for the double-entry general ledger:
 * - Trial Balance calculation (verifying sum(Debit) == sum(Credit) across all accounts)
 * - Ledger transaction integrity audit (detecting imbalanced lines or single-line transactions)
 * - Tenant isolation audit (cross-business account reference detection)
 * - Reversal lineage and offset completeness validation
 * - Unposted draft inspection
 *
 * Note: These reconciliation primitives never silently repair financial data; they report discrepancies.
 */

import { prisma } from "@/lib/db/prisma";

export interface AccountBalanceSummary {
  accountId: string;
  code: string;
  name: string;
  category: string;
  normalBalance: string;
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
}

export interface TrialBalanceResult {
  businessId: string;
  asOfDate: Date;
  accounts: AccountBalanceSummary[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
  variance: number;
}

export interface LedgerIntegrityReport {
  businessId: string;
  auditedAt: Date;
  totalPostedTransactions: number;
  totalPostedLines: number;
  imbalancedTransactionsCount: number;
  imbalancedTransactions: Array<{
    transactionId: string;
    transactionNumber: string;
    debitSum: number;
    creditSum: number;
    variance: number;
  }>;
  singleLineTransactionsCount: number;
  crossTenantViolationsCount: number;
  reversalDiscrepanciesCount: number;
  reversalDiscrepancies: Array<{
    originalTxnNumber: string;
    reversalTxnNumber: string;
    originalTotal: number;
    reversalTotal: number;
    variance: number;
  }>;
  unpostedDraftsCount: number;
  isHealthy: boolean;
}

/**
 * Computes an authoritative Trial Balance across all active accounts for a business.
 */
export async function getTrialBalance(businessId: string, asOfDate?: Date, client?: any): Promise<TrialBalanceResult> {
  const db = client || prisma;
  const cutoff = asOfDate || new Date();

  const accounts = await db.account.findMany({
    where: { businessId, isActive: true },
    orderBy: { code: "asc" },
  });

  const entriesAggregate = await db.journalEntry.groupBy({
    by: ["accountId"],
    where: {
      businessId,
      transaction: {
        status: "POSTED",
        transactionDate: { lte: cutoff },
      },
    },
    _sum: {
      debit: true,
      credit: true,
    },
  });

  const entryMap = new Map<string, { debit: number; credit: number }>();
  for (const item of entriesAggregate) {
    entryMap.set(item.accountId, {
      debit: item._sum.debit ? item._sum.debit.toNumber() : 0,
      credit: item._sum.credit ? item._sum.credit.toNumber() : 0,
    });
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const accountSummaries: AccountBalanceSummary[] = accounts.map((acct: any) => {
    const sums = entryMap.get(acct.id) || { debit: 0, credit: 0 };
    const debit = Math.round(sums.debit * 100) / 100;
    const credit = Math.round(sums.credit * 100) / 100;

    totalDebit = Math.round((totalDebit + debit) * 100) / 100;
    totalCredit = Math.round((totalCredit + credit) * 100) / 100;

    // Net balance based on normal balance direction
    const netBalance =
      acct.normalBalance === "DEBIT"
        ? Math.round((debit - credit) * 100) / 100
        : Math.round((credit - debit) * 100) / 100;

    return {
      accountId: acct.id,
      code: acct.code,
      name: acct.name,
      category: acct.category,
      normalBalance: acct.normalBalance,
      totalDebit: debit,
      totalCredit: credit,
      netBalance,
    };
  });

  const variance = Math.round(Math.abs(totalDebit - totalCredit) * 100) / 100;

  return {
    businessId,
    asOfDate: cutoff,
    accounts: accountSummaries,
    totalDebit,
    totalCredit,
    isBalanced: variance === 0,
    variance,
  };
}

/**
 * Conducts a forensic integrity audit across all posted transactions for a business.
 */
export async function auditLedgerIntegrity(businessId: string, client?: any): Promise<LedgerIntegrityReport> {
  const db = client || prisma;

  // 1. Fetch all posted transactions with lines
  const postedTransactions = await db.journalTransaction.findMany({
    where: { businessId, status: "POSTED" },
    include: {
      entries: { select: { accountId: true, debit: true, credit: true, businessId: true } },
    },
  });

  const imbalancedTransactions: Array<{
    transactionId: string;
    transactionNumber: string;
    debitSum: number;
    creditSum: number;
    variance: number;
  }> = [];

  let singleLineTransactionsCount = 0;
  let crossTenantViolationsCount = 0;
  let totalPostedLines = 0;

  for (const txn of postedTransactions) {
    totalPostedLines += txn.entries.length;

    if (txn.entries.length < 2) {
      singleLineTransactionsCount++;
    }

    let debitSum = 0;
    let creditSum = 0;

    for (const entry of txn.entries) {
      if (entry.businessId !== businessId) {
        crossTenantViolationsCount++;
      }
      debitSum += entry.debit.toNumber();
      creditSum += entry.credit.toNumber();
    }

    debitSum = Math.round(debitSum * 100) / 100;
    creditSum = Math.round(creditSum * 100) / 100;

    if (debitSum !== creditSum) {
      imbalancedTransactions.push({
        transactionId: txn.id,
        transactionNumber: txn.transactionNumber,
        debitSum,
        creditSum,
        variance: Math.round(Math.abs(debitSum - creditSum) * 100) / 100,
      });
    }
  }

  // 2. Audit Reversal Links
  const reversals = await db.journalReversal.findMany({
    where: { businessId },
    include: {
      originalTransaction: { include: { entries: true } },
      reversalTransaction: { include: { entries: true } },
    },
  });

  const reversalDiscrepancies: Array<{
    originalTxnNumber: string;
    reversalTxnNumber: string;
    originalTotal: number;
    reversalTotal: number;
    variance: number;
  }> = [];

  for (const rev of reversals) {
    const origTotal = Math.round(
      rev.originalTransaction.entries.reduce((sum: number, e: any) => sum + e.debit.toNumber(), 0) * 100
    ) / 100;
    const revTotal = Math.round(
      rev.reversalTransaction.entries.reduce((sum: number, e: any) => sum + e.debit.toNumber(), 0) * 100
    ) / 100;

    if (origTotal !== revTotal) {
      reversalDiscrepancies.push({
        originalTxnNumber: rev.originalTransaction.transactionNumber,
        reversalTxnNumber: rev.reversalTransaction.transactionNumber,
        originalTotal: origTotal,
        reversalTotal: revTotal,
        variance: Math.round(Math.abs(origTotal - revTotal) * 100) / 100,
      });
    }
  }

  // 3. Count unposted drafts
  const unpostedDraftsCount = await db.journalTransaction.count({
    where: { businessId, status: "DRAFT" },
  });

  const isHealthy =
    imbalancedTransactions.length === 0 &&
    singleLineTransactionsCount === 0 &&
    crossTenantViolationsCount === 0 &&
    reversalDiscrepancies.length === 0;

  return {
    businessId,
    auditedAt: new Date(),
    totalPostedTransactions: postedTransactions.length,
    totalPostedLines,
    imbalancedTransactionsCount: imbalancedTransactions.length,
    imbalancedTransactions,
    singleLineTransactionsCount,
    crossTenantViolationsCount,
    reversalDiscrepanciesCount: reversalDiscrepancies.length,
    reversalDiscrepancies,
    unpostedDraftsCount,
    isHealthy,
  };
}
