/**
 * AVENCIA 2.0 — FINANCIAL CORE LEDGER SERVICE
 *
 * Implements authoritative double-entry accounting operations:
 * - Tenant-isolated Chart of Accounts initialization
 * - FinancialEvent identity creation and idempotency
 * - Draft JournalTransaction & JournalEntry lifecycle
 * - Atomic posting procedure enforcing 2+ lines, debit == credit, and positive values
 * - Non-destructive reversal transactions with JournalReversal linkage
 */

import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";

export enum LedgerAccountCategory {
  ASSET = "ASSET",
  LIABILITY = "LIABILITY",
  EQUITY = "EQUITY",
  REVENUE = "REVENUE",
  EXPENSE = "EXPENSE",
}

export enum LedgerNormalBalance {
  DEBIT = "DEBIT",
  CREDIT = "CREDIT",
}

export enum LedgerJournalStatus {
  DRAFT = "DRAFT",
  POSTED = "POSTED",
  ABORTED = "ABORTED",
}

export enum FinancialEventTypeEnum {
  SALE_CHECKOUT = "SALE_CHECKOUT",
  SALE_PAYMENT = "SALE_PAYMENT",
  DEBT_PAYMENT = "DEBT_PAYMENT",
  EXPENSE_PAYMENT = "EXPENSE_PAYMENT",
  EXPENSE_ACCRUAL = "EXPENSE_ACCRUAL",
  BANK_DEPOSIT = "BANK_DEPOSIT",
  INTERNAL_TRANSFER = "INTERNAL_TRANSFER",
  INVENTORY_PURCHASE = "INVENTORY_PURCHASE",
  INVENTORY_ADJUSTMENT = "INVENTORY_ADJUSTMENT",
  OWNER_DISTRIBUTION = "OWNER_DISTRIBUTION",
  CUSTOMER_REFUND = "CUSTOMER_REFUND",
  REVERSAL = "REVERSAL",
  MIGRATION_OPENING_BALANCE = "MIGRATION_OPENING_BALANCE",
  CREDIT_REDEMPTION = "CREDIT_REDEMPTION",
  REFERRAL_REWARD = "REFERRAL_REWARD",
  REFERRAL_REVERSAL = "REFERRAL_REVERSAL",
  CREDIT_EXPIRY = "CREDIT_EXPIRY",
}

export interface JournalLineInput {
  accountId: string;
  debit: number;
  credit: number;
  description?: string | null;
}

export interface CreateFinancialEventInput {
  businessId: string;
  eventType: FinancialEventTypeEnum | string;
  sourceType: string;
  sourceId: string;
  eventSequence?: number;
  eventDate?: Date | null;
  idempotencyKey?: string | null;
  metadata?: any;
}

export interface CreateJournalTransactionInput {
  businessId: string;
  description: string;
  transactionDate?: Date | null;
  eventId?: string | null;
  lines: JournalLineInput[];
  postedById?: string | null;
  autoPost?: boolean;
}

export interface ReverseTransactionInput {
  businessId: string;
  transactionId: string;
  reason: string;
  reversedById?: string | null;
}

/**
 * Standard Default Chart of Accounts for Avencia Luxury.
 */
export const STANDARD_CHART_OF_ACCOUNTS = [
  // 1000 - ASSETS
  { code: "1110", name: "Asset: Cash Drawer (Store Till)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1120", name: "Asset: Mobile Money Wallet (Merchant)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1130", name: "Asset: Commercial Bank (Operating)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1140", name: "Asset: Commercial Bank (Reserve/Savings)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1190", name: "Asset: Unclassified Clearing Tender", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1210", name: "Asset: Accounts Receivable (Customer Debt)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1310", name: "Asset: Merchandise Inventory (Perfumes)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1390", name: "Asset: Landed Cost Clearing", category: "ASSET", normalBalance: "DEBIT" },

  // 2000 - LIABILITIES
  { code: "2110", name: "Liability: Accounts Payable (Supplier/Freight)", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2120", name: "Liability: Goods Received Not Invoiced (GRNI)", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2210", name: "Liability: Customer Advance Deposits", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2220", name: "Liability: Unreconciled Customer Remittance Suspense", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2230", name: "Liability: Customer Store Credit & Referral Liability", category: "LIABILITY", normalBalance: "CREDIT" },

  // 3000 - EQUITY
  { code: "3110", name: "Equity: Owner Contributed Capital", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3210", name: "Equity: Retained Earnings", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3310", name: "Equity: Stock Capital Replacement Reserve", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3320", name: "Equity: General Reserve & Expansion Fund", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3420", name: "Equity: Unexplained Cutover Variance", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3510", name: "Equity: Owner Drawings / Distributions", category: "EQUITY", normalBalance: "DEBIT" },

  // 4000 - REVENUE
  { code: "4110", name: "Revenue: Gross Merchandise Sales", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4120", name: "Revenue: Sales Discounts Allowed", category: "REVENUE", normalBalance: "DEBIT" },
  { code: "4130", name: "Revenue: Sales Returns & Allowances", category: "REVENUE", normalBalance: "DEBIT" },
  { code: "4190", name: "Revenue: Store Credit Breakage Income", category: "REVENUE", normalBalance: "CREDIT" },

  // 5000 - COST OF GOODS SOLD
  { code: "5110", name: "COGS: Wholesale Merchandise Sold", category: "COGS", normalBalance: "DEBIT" },
  { code: "5120", name: "COGS: Inbound Freight & Customs Amortization", category: "COGS", normalBalance: "DEBIT" },

  // 6000 - OPERATING EXPENSES
  { code: "6110", name: "Expense: Transport & Customer Delivery", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6120", name: "Expense: Packaging & Supplies", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6130", name: "Expense: Marketing & Influencers", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6140", name: "Expense: Store Operations & Utilities", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6150", name: "Expense: Damaged & Spoiled Stock", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6160", name: "Expense: Inventory Transit Loss", category: "EXPENSE", normalBalance: "DEBIT" },
];

/**
 * Idempotently initializes the standard Chart of Accounts for a business tenant.
 */
export async function initializeChartOfAccounts(businessId: string, client?: any) {
  const db = client || prisma;
  const created: any[] = [];

  for (const acct of STANDARD_CHART_OF_ACCOUNTS) {
    const existing = await db.account.findUnique({
      where: {
        businessId_code: {
          businessId,
          code: acct.code,
        },
      },
    });

    if (!existing) {
      const isCOGS = acct.category === "COGS";
      const record = await db.account.create({
        data: {
          businessId,
          code: acct.code,
          name: acct.name,
          category: isCOGS ? "EXPENSE" : acct.category,
          normalBalance: acct.normalBalance,
          isActive: true,
          isSystem: true,
        },
      });
      created.push(record);
    }
  }

  return created;
}

/**
 * Creates an immutable FinancialEvent with durable server-side idempotency.
 */
export async function createFinancialEvent(input: CreateFinancialEventInput, client?: any) {
  const db = client || prisma;

  // 1. Idempotency Check via idempotencyKey
  if (input.idempotencyKey && input.idempotencyKey.trim()) {
    const existingByKey = await db.financialEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey.trim() },
    });
    if (existingByKey) {
      return Object.assign(existingByKey, { isIdempotentReplay: true });
    }
  }

  // 2. Identity Check via composite key (businessId, sourceType, sourceId, eventType, eventSequence)
  const eventSequence = input.eventSequence || 1;
  const existingByIdentity = await db.financialEvent.findUnique({
    where: {
      businessId_sourceType_sourceId_eventType_eventSequence: {
        businessId: input.businessId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        eventType: input.eventType as any,
        eventSequence,
      },
    },
  });

  if (existingByIdentity) {
    return Object.assign(existingByIdentity, { isIdempotentReplay: true });
  }

  // 3. Create fresh event
  return await db.financialEvent.create({
    data: {
      businessId: input.businessId,
      eventType: input.eventType as any,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      eventSequence,
      eventDate: input.eventDate || new Date(),
      idempotencyKey: input.idempotencyKey?.trim() || null,
      metadata: input.metadata || null,
    },
  });
}

/**
 * Generates the next sequential transaction number for a business (e.g. TXN-2026-000001).
 * DEF-TRANSACTION-LOCK-GAP Remediation:
 * Serializes transaction number generation per business using PostgreSQL transaction advisory lock
 * `pg_advisory_xact_lock(hashtext('txn_seq:' || businessId || ':' || year))` so concurrent draft
 * creations never generate identical sequence numbers before commit.
 */
export async function generateTransactionNumber(businessId: string, client?: any): Promise<string> {
  const db = client || prisma;
  const year = new Date().getFullYear();
  const prefix = `TXN-${year}-`;

  // Acquire transaction-scoped advisory lock (Tier 7 leaf lock) fail-closed via $queryRaw
  const lockKey = `txn_seq:${businessId}:${year}`;
  await acquireFailClosedAdvisoryLock(db, lockKey);

  const latest = await db.journalTransaction.findFirst({
    where: {
      businessId,
      transactionNumber: { startsWith: prefix },
    },
    orderBy: { transactionNumber: "desc" },
    select: { transactionNumber: true },
  });

  if (!latest) {
    return `${prefix}000001`;
  }

  const currentNumStr = latest.transactionNumber.replace(prefix, "");
  const currentNum = parseInt(currentNumStr, 10);
  const nextNum = isNaN(currentNum) ? 1 : currentNum + 1;
  return `${prefix}${nextNum.toString().padStart(6, "0")}`;
}

/**
 * Validates double-entry balance and line constraints in software before dispatching to PostgreSQL.
 */
export function validateJournalLines(lines: JournalLineInput[]) {
  if (!lines || lines.length < 2) {
    throw new Error("Financial Integrity Error: A journal transaction must contain at least 2 lines.");
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const debit = Math.round((Number(line.debit) || 0) * 100) / 100;
    const credit = Math.round((Number(line.credit) || 0) * 100) / 100;

    if (debit < 0 || credit < 0) {
      throw new Error(`Financial Integrity Error: Line ${i + 1} contains negative amounts.`);
    }

    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error(
        `Financial Integrity Error: Line ${i + 1} must contain exactly one positive side (debit OR credit).`
      );
    }

    totalDebit = Math.round((totalDebit + debit) * 100) / 100;
    totalCredit = Math.round((totalCredit + credit) * 100) / 100;
  }

  if (totalDebit !== totalCredit) {
    throw new Error(
      `Financial Imbalance Error: Debits (GH₵${totalDebit.toFixed(2)}) do not equal credits (GH₵${totalCredit.toFixed(2)}). Variance: GH₵${Math.abs(totalDebit - totalCredit).toFixed(2)}`
    );
  }

  if (totalDebit <= 0) {
    throw new Error("Financial Integrity Error: Total transaction value must be greater than zero.");
  }

  return { totalDebit, totalCredit, validLinesCount: lines.length };
}

/**
 * Executes `fn` inside an interactive transaction if `client` is a PrismaClient (has `$transaction`),
 * or reuses `client` directly when `client` is already an active Prisma TransactionClient (`tx`).
 */
async function runInTransaction(client: any, fn: (tx: any) => Promise<any>): Promise<any> {
  if (client && typeof client.$transaction !== "function") {
    return await fn(client);
  }
  const db = client || prisma;
  return await db.$transaction(fn);
}

/**
 * Core Journal Transaction Creation & Optional Atomic Posting.
 */
export async function createJournalTransaction(
  input: CreateJournalTransactionInput,
  client?: any
) {
  const { businessId, description, transactionDate, eventId, lines, postedById, autoPost = true } = input;

  // 1. Software Pre-Validation
  validateJournalLines(lines);

  // 2. Execute in transaction (reusing active tx if provided)
  return await runInTransaction(client, async (tx: any) => {
    // Verify all accounts belong to the tenant and are active
    const accountIds = Array.from(new Set(lines.map((l) => l.accountId)));
    const verifiedAccounts = await tx.account.findMany({
      where: {
        id: { in: accountIds },
        businessId,
        isActive: true,
      },
    });

    if (verifiedAccounts.length !== accountIds.length) {
      throw new Error(
        "Cross-Tenant or Inactive Account Error: One or more accounts do not exist, are inactive, or belong to another business."
      );
    }

    const transactionNumber = await generateTransactionNumber(businessId, tx);

    // Create Transaction Header as DRAFT first so trg_immutable_posted_entry allows inserting lines,
    // then transition DRAFT -> POSTED after entries exist (allowed by trg_immutable_posted_transaction).
    const createdTxn = await tx.journalTransaction.create({
      data: {
        businessId,
        transactionNumber,
        transactionDate: transactionDate || new Date(),
        eventId: eventId || null,
        description: description.trim(),
        status: "DRAFT",
        postedAt: null,
        postedById: null,
      },
    });

    // Create Journal Entries
    const entryData = lines.map((line, idx) => ({
      transactionId: createdTxn.id,
      businessId,
      accountId: line.accountId,
      debit: new Prisma.Decimal(Math.round((Number(line.debit) || 0) * 100) / 100),
      credit: new Prisma.Decimal(Math.round((Number(line.credit) || 0) * 100) / 100),
      lineNumber: idx + 1,
      description: line.description?.trim() || null,
    }));

    await tx.journalEntry.createMany({
      data: entryData,
    });

    if (autoPost) {
      await tx.journalTransaction.update({
        where: { id: createdTxn.id },
        data: {
          status: "POSTED",
          postedAt: new Date(),
          postedById: postedById || null,
        },
      });
    }

    return await tx.journalTransaction.findUniqueOrThrow({
      where: { id: createdTxn.id },
      include: {
        entries: {
          include: { account: true },
          orderBy: { lineNumber: "asc" },
        },
        financialEvent: true,
      },
    });
  });
}

/**
 * Reverses a posted journal transaction non-destructively.
 * Creates an offsetting compensating transaction and records linkage in JournalReversal.
 * The original transaction is NEVER modified.
 */
export async function reverseJournalTransaction(input: ReverseTransactionInput, client?: any) {
  const { businessId, transactionId, reason, reversedById } = input;

  if (!reason || !reason.trim()) {
    throw new Error("Financial Audit Error: A reversal reason is required.");
  }

  return await runInTransaction(client, async (tx: any) => {
    // 1. Fetch original transaction with lines
    const original = await tx.journalTransaction.findUnique({
      where: { id: transactionId },
      include: {
        entries: { orderBy: { lineNumber: "asc" } },
        reversalOrigin: true,
      },
    });

    if (!original) {
      throw new Error("Journal transaction not found.");
    }

    if (original.businessId !== businessId) {
      throw new Error("Cross-Tenant Error: Cannot reverse a transaction belonging to another business.");
    }

    if (original.status !== "POSTED") {
      throw new Error(`Invalid Status: Only POSTED transactions can be reversed. Current status is ${original.status}.`);
    }

    if (original.reversalOrigin) {
      throw new Error("Duplicate Reversal Error: This transaction has already been reversed.");
    }

    // 2. Generate Compensating Inverted Lines
    const invertedLines: JournalLineInput[] = original.entries.map((entry: any) => ({
      accountId: entry.accountId,
      debit: entry.credit.toNumber(),
      credit: entry.debit.toNumber(),
      description: `Reversal of ${original.transactionNumber} line ${entry.lineNumber}: ${reason.trim()}`,
    }));

    // 3. Create Compensating Transaction as DRAFT first so trg_immutable_posted_entry allows entries
    const reversalTxnNumber = await generateTransactionNumber(businessId, tx);
    const reversalTxn = await tx.journalTransaction.create({
      data: {
        businessId,
        transactionNumber: reversalTxnNumber,
        transactionDate: new Date(),
        description: `REVERSAL of ${original.transactionNumber}: ${reason.trim()}`,
        status: "DRAFT",
        postedAt: null,
        postedById: null,
      },
    });

    // 4. Insert Inverted Entries
    const entryData = invertedLines.map((line, idx) => ({
      transactionId: reversalTxn.id,
      businessId,
      accountId: line.accountId,
      debit: new Prisma.Decimal(line.debit),
      credit: new Prisma.Decimal(line.credit),
      lineNumber: idx + 1,
      description: line.description || null,
    }));

    await tx.journalEntry.createMany({
      data: entryData,
    });

    const postedReversalTxn = await tx.journalTransaction.update({
      where: { id: reversalTxn.id },
      data: {
        status: "POSTED",
        postedAt: new Date(),
        postedById: reversedById || null,
      },
    });

    // 5. Register Immutable JournalReversal Linkage
    const reversalLink = await tx.journalReversal.create({
      data: {
        businessId,
        originalTransactionId: original.id,
        reversalTransactionId: reversalTxn.id,
        reason: reason.trim(),
        reversedById: reversedById || null,
      },
    });

    return {
      originalTransaction: original,
      reversalTransaction: postedReversalTxn,
      reversalLink,
    };
  });
}
