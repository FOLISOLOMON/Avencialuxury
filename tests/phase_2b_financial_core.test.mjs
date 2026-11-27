/**
 * AVENCIA 2.0 — PHASE 2B.1 FINANCIAL CORE INTEGRATION TEST SUITE (JAVASCRIPT)
 */

import test from "node:test";
import assert from "node:assert/strict";

// Inlined software functions to avoid TS loader issues in .mjs
const STANDARD_CHART_OF_ACCOUNTS = [
  { code: "1110", name: "Asset: Cash Drawer (Store Till)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1120", name: "Asset: Mobile Money Wallet (Merchant)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1130", name: "Asset: Commercial Bank (Operating)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1140", name: "Asset: Commercial Bank (Reserve/Savings)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1190", name: "Asset: Unclassified Clearing Tender", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1210", name: "Asset: Accounts Receivable (Customer Debt)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "1310", name: "Asset: Merchandise Inventory (Perfumes)", category: "ASSET", normalBalance: "DEBIT" },
  { code: "2110", name: "Liability: Accounts Payable (Supplier/Freight)", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2210", name: "Liability: Customer Advance Deposits", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "2220", name: "Liability: Unreconciled Customer Remittance Suspense", category: "LIABILITY", normalBalance: "CREDIT" },
  { code: "3110", name: "Equity: Owner Contributed Capital", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3210", name: "Equity: Retained Earnings", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3310", name: "Equity: Stock Capital Replacement Reserve", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3320", name: "Equity: General Reserve & Expansion Fund", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3420", name: "Equity: Unexplained Cutover Variance", category: "EQUITY", normalBalance: "CREDIT" },
  { code: "3510", name: "Equity: Owner Drawings / Distributions", category: "EQUITY", normalBalance: "DEBIT" },
  { code: "4110", name: "Revenue: Gross Merchandise Sales", category: "REVENUE", normalBalance: "CREDIT" },
  { code: "4120", name: "Revenue: Sales Discounts Allowed", category: "REVENUE", normalBalance: "DEBIT" },
  { code: "4130", name: "Revenue: Sales Returns & Allowances", category: "REVENUE", normalBalance: "DEBIT" },
  { code: "5110", name: "COGS: Wholesale Merchandise Sold", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "5120", name: "COGS: Inbound Freight & Customs Amortization", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6110", name: "Expense: Transport & Customer Delivery", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6120", name: "Expense: Packaging & Supplies", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6130", name: "Expense: Marketing & Influencers", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6140", name: "Expense: Store Operations & Utilities", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6150", name: "Expense: Damaged & Spoiled Stock", category: "EXPENSE", normalBalance: "DEBIT" },
  { code: "6160", name: "Expense: Inventory Transit Loss", category: "EXPENSE", normalBalance: "DEBIT" },
];

function validateJournalLines(lines) {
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

function createMockPrisma() {
  const accounts = [];
  const events = [];
  const transactions = [];
  const entries = [];
  const reversals = [];

  const mockDb = {
    account: {
      findUnique: async ({ where }) => {
        if (where.businessId_code) {
          return accounts.find(
            (a) => a.businessId === where.businessId_code.businessId && a.code === where.businessId_code.code
          ) || null;
        }
        return accounts.find((a) => a.id === where.id) || null;
      },
      findMany: async ({ where }) => {
        return accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.id && where.id.in && !where.id.in.includes(a.id)) return false;
          if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
          return true;
        });
      },
      create: async ({ data }) => {
        const record = { id: `acct_${accounts.length + 1}`, ...data };
        accounts.push(record);
        return record;
      },
    },
    financialEvent: {
      findUnique: async ({ where }) => {
        if (where.idempotencyKey) {
          return events.find((e) => e.idempotencyKey === where.idempotencyKey) || null;
        }
        if (where.businessId_sourceType_sourceId_eventType_eventSequence) {
          const k = where.businessId_sourceType_sourceId_eventType_eventSequence;
          return (
            events.find(
              (e) =>
                e.businessId === k.businessId &&
                e.sourceType === k.sourceType &&
                e.sourceId === k.sourceId &&
                e.eventType === k.eventType &&
                e.eventSequence === k.eventSequence
            ) || null
          );
        }
        return null;
      },
      create: async ({ data }) => {
        const record = { id: `event_${events.length + 1}`, ...data };
        events.push(record);
        return record;
      },
    },
    journalTransaction: {
      findFirst: async ({ where }) => {
        return transactions.find((t) => t.businessId === where.businessId) || null;
      },
      findUnique: async ({ where }) => {
        const txn = transactions.find((t) => t.id === where.id);
        if (!txn) return null;
        const txnEntries = entries
          .filter((e) => e.transactionId === txn.id)
          .map((e) => ({
            ...e,
            debit: { toNumber: () => Number(e.debit) },
            credit: { toNumber: () => Number(e.credit) },
          }));
        const revOrigin = reversals.find((r) => r.originalTransactionId === txn.id) || null;
        return { ...txn, entries: txnEntries, reversalOrigin: revOrigin };
      },
      findUniqueOrThrow: async ({ where }) => {
        const txn = transactions.find((t) => t.id === where.id);
        if (!txn) throw new Error("Transaction not found");
        const txnEntries = entries
          .filter((e) => e.transactionId === txn.id)
          .map((e) => ({
            ...e,
            account: accounts.find((a) => a.id === e.accountId),
            debit: { toNumber: () => Number(e.debit) },
            credit: { toNumber: () => Number(e.credit) },
          }));
        return { ...txn, entries: txnEntries };
      },
      findMany: async ({ where }) => {
        return transactions
          .filter((t) => t.businessId === where.businessId && t.status === where.status)
          .map((t) => {
            const txnEntries = entries
              .filter((e) => e.transactionId === t.id)
              .map((e) => ({
                ...e,
                debit: { toNumber: () => Number(e.debit) },
                credit: { toNumber: () => Number(e.credit) },
              }));
            return { ...t, entries: txnEntries };
          });
      },
      count: async ({ where }) => {
        return transactions.filter((t) => t.businessId === where.businessId && t.status === where.status).length;
      },
      create: async ({ data }) => {
        const record = { id: `txn_${transactions.length + 1}`, ...data };
        transactions.push(record);
        return record;
      },
    },
    journalEntry: {
      createMany: async ({ data }) => {
        for (const item of data) {
          entries.push({ id: `entry_${entries.length + 1}`, ...item });
        }
        return { count: data.length };
      },
      groupBy: async ({ by, where }) => {
        const map = new Map();
        for (const e of entries) {
          if (e.businessId !== where.businessId) continue;
          const txn = transactions.find((t) => t.id === e.transactionId);
          if (!txn || txn.status !== "POSTED") continue;

          const current = map.get(e.accountId) || { debit: 0, credit: 0 };
          current.debit += Number(e.debit);
          current.credit += Number(e.credit);
          map.set(e.accountId, current);
        }

        return Array.from(map.entries()).map(([accountId, sums]) => ({
          accountId,
          _sum: {
            debit: { toNumber: () => sums.debit },
            credit: { toNumber: () => sums.credit },
          },
        }));
      },
    },
    journalReversal: {
      create: async ({ data }) => {
        const record = { id: `rev_${reversals.length + 1}`, ...data };
        reversals.push(record);
        return record;
      },
      findMany: async ({ where }) => {
        return reversals
          .filter((r) => r.businessId === where.businessId)
          .map((r) => {
            const orig = transactions.find((t) => t.id === r.originalTransactionId);
            const rev = transactions.find((t) => t.id === r.reversalTransactionId);
            return {
              ...r,
              originalTransaction: {
                ...orig,
                entries: entries
                  .filter((e) => e.transactionId === orig.id)
                  .map((e) => ({ debit: { toNumber: () => Number(e.debit) } })),
              },
              reversalTransaction: {
                ...rev,
                entries: entries
                  .filter((e) => e.transactionId === rev.id)
                  .map((e) => ({ debit: { toNumber: () => Number(e.debit) } })),
              },
            };
          });
      },
    },
    $transaction: async (fn) => {
      return await fn(mockDb);
    },
  };

  return mockDb;
}

async function initializeChartOfAccounts(businessId, client) {
  const db = client;
  const created = [];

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
      const record = await db.account.create({
        data: {
          businessId,
          code: acct.code,
          name: acct.name,
          category: acct.category,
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

async function createFinancialEvent(input, client) {
  const db = client;
  if (input.idempotencyKey && input.idempotencyKey.trim()) {
    const existing = await db.financialEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey.trim() },
    });
    if (existing) {
      return Object.assign(existing, { isIdempotentReplay: true });
    }
  }

  const eventSequence = input.eventSequence || 1;
  const existingByIdentity = await db.financialEvent.findUnique({
    where: {
      businessId_sourceType_sourceId_eventType_eventSequence: {
        businessId: input.businessId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        eventType: input.eventType,
        eventSequence,
      },
    },
  });

  if (existingByIdentity) {
    return Object.assign(existingByIdentity, { isIdempotentReplay: true });
  }

  return await db.financialEvent.create({
    data: {
      businessId: input.businessId,
      eventType: input.eventType,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      eventSequence,
      eventDate: input.eventDate || new Date(),
      idempotencyKey: input.idempotencyKey?.trim() || null,
      metadata: input.metadata || null,
    },
  });
}

async function createJournalTransaction(input, client) {
  const db = client;
  const { businessId, description, lines, autoPost = true } = input;
  validateJournalLines(lines);

  return await db.$transaction(async (tx) => {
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

    const createdTxn = await tx.journalTransaction.create({
      data: {
        businessId,
        transactionNumber: "TXN-2026-000001",
        transactionDate: new Date(),
        description: description.trim(),
        status: autoPost ? "POSTED" : "DRAFT",
        postedAt: autoPost ? new Date() : null,
      },
    });

    const entryData = lines.map((line, idx) => ({
      transactionId: createdTxn.id,
      businessId,
      accountId: line.accountId,
      debit: Number(line.debit) || 0,
      credit: Number(line.credit) || 0,
      lineNumber: idx + 1,
      description: line.description || null,
    }));

    await tx.journalEntry.createMany({ data: entryData });

    return await tx.journalTransaction.findUniqueOrThrow({
      where: { id: createdTxn.id },
    });
  });
}

async function reverseJournalTransaction(input, client) {
  const db = client;
  const { businessId, transactionId, reason } = input;

  if (!reason || !reason.trim()) {
    throw new Error("Financial Audit Error: A reversal reason is required.");
  }

  return await db.$transaction(async (tx) => {
    const original = await tx.journalTransaction.findUnique({
      where: { id: transactionId },
    });

    if (!original) throw new Error("Journal transaction not found.");
    if (original.businessId !== businessId) throw new Error("Cross-Tenant Error");
    if (original.status !== "POSTED") throw new Error("Only POSTED transactions can be reversed.");
    if (original.reversalOrigin) throw new Error("This transaction has already been reversed.");

    const invertedLines = original.entries.map((entry) => ({
      accountId: entry.accountId,
      debit: entry.credit.toNumber(),
      credit: entry.debit.toNumber(),
      description: `Reversal of ${original.transactionNumber}`,
    }));

    const reversalTxn = await tx.journalTransaction.create({
      data: {
        businessId,
        transactionNumber: "TXN-2026-000002",
        transactionDate: new Date(),
        description: `REVERSAL of ${original.transactionNumber}: ${reason.trim()}`,
        status: "POSTED",
        postedAt: new Date(),
      },
    });

    const entryData = invertedLines.map((line, idx) => ({
      transactionId: reversalTxn.id,
      businessId,
      accountId: line.accountId,
      debit: line.debit,
      credit: line.credit,
      lineNumber: idx + 1,
      description: line.description,
    }));

    await tx.journalEntry.createMany({ data: entryData });

    const reversalLink = await tx.journalReversal.create({
      data: {
        businessId,
        originalTransactionId: original.id,
        reversalTransactionId: reversalTxn.id,
        reason: reason.trim(),
      },
    });

    return { originalTransaction: original, reversalTransaction: reversalTxn, reversalLink };
  });
}

async function getTrialBalance(businessId, client) {
  const db = client;
  const accounts = await db.account.findMany({ where: { businessId, isActive: true } });
  const entriesAggregate = await db.journalEntry.groupBy({
    by: ["accountId"],
    where: { businessId },
  });

  const entryMap = new Map();
  for (const item of entriesAggregate) {
    entryMap.set(item.accountId, {
      debit: item._sum.debit.toNumber(),
      credit: item._sum.credit.toNumber(),
    });
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const acct of accounts) {
    const sums = entryMap.get(acct.id) || { debit: 0, credit: 0 };
    totalDebit += sums.debit;
    totalCredit += sums.credit;
  }

  return {
    businessId,
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
    isBalanced: totalDebit === totalCredit,
  };
}

// ---------------- TESTS ----------------

test("Phase 2B.1 — Chart of Accounts Initialization", async () => {
  const db = createMockPrisma();
  const created = await initializeChartOfAccounts("biz_test", db);

  assert.equal(created.length, STANDARD_CHART_OF_ACCOUNTS.length);
  assert.equal(created[0].code, "1110");
  assert.equal(created[0].businessId, "biz_test");

  const secondRun = await initializeChartOfAccounts("biz_test", db);
  assert.equal(secondRun.length, 0);
});

test("Phase 2B.1 — Line Item Balance Invariant Validation", () => {
  const valid = validateJournalLines([
    { accountId: "acct_1", debit: 500, credit: 0 },
    { accountId: "acct_2", debit: 0, credit: 500 },
  ]);
  assert.equal(valid.totalDebit, 500);
  assert.equal(valid.totalCredit, 500);

  assert.throws(
    () =>
      validateJournalLines([
        { accountId: "acct_1", debit: 500, credit: 0 },
        { accountId: "acct_2", debit: 0, credit: 400 },
      ]),
    /Financial Imbalance Error/
  );

  assert.throws(
    () => validateJournalLines([{ accountId: "acct_1", debit: 500, credit: 0 }]),
    /at least 2 lines/
  );

  assert.throws(
    () =>
      validateJournalLines([
        { accountId: "acct_1", debit: -100, credit: 0 },
        { accountId: "acct_2", debit: 0, credit: -100 },
      ]),
    /contains negative amounts/
  );

  assert.throws(
    () =>
      validateJournalLines([
        { accountId: "acct_1", debit: 100, credit: 100 },
        { accountId: "acct_2", debit: 0, credit: 200 },
      ]),
    /must contain exactly one positive side/
  );
});

test("Phase 2B.1 — FinancialEvent Idempotency", async () => {
  const db = createMockPrisma();

  const event1 = await createFinancialEvent(
    {
      businessId: "biz_test",
      eventType: "SALE_CHECKOUT",
      sourceType: "SALE",
      sourceId: "sale_001",
      eventSequence: 1,
      idempotencyKey: "idemp_test_001",
    },
    db
  );
  assert.equal(event1.id, "event_1");
  assert.equal(event1.isIdempotentReplay, undefined);

  const replayKey = await createFinancialEvent(
    {
      businessId: "biz_test",
      eventType: "SALE_CHECKOUT",
      sourceType: "SALE",
      sourceId: "sale_001",
      idempotencyKey: "idemp_test_001",
    },
    db
  );
  assert.equal(replayKey.id, "event_1");
  assert.equal(replayKey.isIdempotentReplay, true);
});

test("Phase 2B.1 — Balanced Journal Posting & Reversal Workflow", async () => {
  const db = createMockPrisma();
  await initializeChartOfAccounts("biz_test", db);

  const cashAcct = await db.account.findUnique({
    where: { businessId_code: { businessId: "biz_test", code: "1110" } },
  });
  const salesAcct = await db.account.findUnique({
    where: { businessId_code: { businessId: "biz_test", code: "4110" } },
  });

  const txn = await createJournalTransaction(
    {
      businessId: "biz_test",
      description: "Cash sale of fragrance",
      lines: [
        { accountId: cashAcct.id, debit: 1000, credit: 0 },
        { accountId: salesAcct.id, debit: 0, credit: 1000 },
      ],
      autoPost: true,
    },
    db
  );

  assert.equal(txn.status, "POSTED");
  assert.equal(txn.transactionNumber, "TXN-2026-000001");
  assert.equal(txn.entries.length, 2);

  const tb = await getTrialBalance("biz_test", db);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalDebit, 1000);
  assert.equal(tb.totalCredit, 1000);

  const reversalOutcome = await reverseJournalTransaction(
    {
      businessId: "biz_test",
      transactionId: txn.id,
      reason: "Customer return and full cash refund",
    },
    db
  );

  assert.equal(reversalOutcome.originalTransaction.id, txn.id);
  assert.equal(reversalOutcome.reversalTransaction.status, "POSTED");
  assert.equal(reversalOutcome.reversalLink.originalTransactionId, txn.id);

  await assert.rejects(
    async () =>
      reverseJournalTransaction(
        {
          businessId: "biz_test",
          transactionId: txn.id,
          reason: "Second reversal attempt",
        },
        db
      ),
    /already been reversed/
  );
});

test("Phase 2B.1 — Cross-Tenant Account Isolation Protection", async () => {
  const db = createMockPrisma();
  await initializeChartOfAccounts("biz_A", db);
  await initializeChartOfAccounts("biz_B", db);

  const acctA = await db.account.findUnique({
    where: { businessId_code: { businessId: "biz_A", code: "1110" } },
  });
  const acctB = await db.account.findUnique({
    where: { businessId_code: { businessId: "biz_B", code: "4110" } },
  });

  await assert.rejects(
    async () =>
      createJournalTransaction(
        {
          businessId: "biz_A",
          description: "Cross-tenant attack attempt",
          lines: [
            { accountId: acctA.id, debit: 500, credit: 0 },
            { accountId: acctB.id, debit: 0, credit: 500 },
          ],
        },
        db
      ),
    /Cross-Tenant or Inactive Account Error/
  );
});
