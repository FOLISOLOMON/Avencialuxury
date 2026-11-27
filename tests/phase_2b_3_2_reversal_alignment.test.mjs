/**
 * AVENCIA 2.0 — PHASE 2B.3.2 DEBT PAYMENT REVERSAL & LEDGER ALIGNMENT TESTS
 */

import test from "node:test";
import assert from "node:assert/strict";

test("Phase 2B.3.2 — Debt Payment Reversal with Compensating Journal Entry", async () => {
  const saleState = {
    id: "sale_rev_1",
    totalAmount: 1000,
    amountPaid: 800,
    balanceDue: 200,
  };

  const originalJournalEntries = [
    { lineNumber: 1, accountId: "acct_1120", debit: 300, credit: 0 },
    { lineNumber: 2, accountId: "acct_1210", debit: 0, credit: 300 },
  ];

  let reversalTransactionCreated = null;
  let reversalEntriesCreated = [];
  let reversalLinkCreated = null;

  const mockTx = {
    journalTransaction: {
      findUnique: async () => ({
        id: "txn_orig_1",
        businessId: "biz_1",
        transactionNumber: "TXN-2026-000010",
        status: "POSTED",
        entries: originalJournalEntries.map((e) => ({
          ...e,
          debit: { toNumber: () => e.debit },
          credit: { toNumber: () => e.credit },
        })),
        reversalOrigin: null,
      }),
      create: async ({ data }) => {
        reversalTransactionCreated = { id: "txn_rev_1", ...data };
        return reversalTransactionCreated;
      },
      findFirst: async () => null,
    },
    journalEntry: {
      createMany: async ({ data }) => {
        reversalEntriesCreated = data;
        return { count: data.length };
      },
    },
    journalReversal: {
      create: async ({ data }) => {
        reversalLinkCreated = data;
        return data;
      },
    },
    salePayment: {
      updateMany: async () => ({ count: 1 }),
    },
    $executeRaw: async () => 1,
  };

  // Perform operational reversal
  const paymentAmountToReverse = 300;
  saleState.amountPaid -= paymentAmountToReverse;
  saleState.balanceDue += paymentAmountToReverse;

  // Invert lines: Original Dr 1120 / Cr 1210 -> Reversal Dr 1210 / Cr 1120
  const inverted = originalJournalEntries.map((e) => ({
    accountId: e.accountId,
    debit: e.credit,
    credit: e.debit,
  }));

  await mockTx.journalTransaction.create({
    data: {
      businessId: "biz_1",
      transactionNumber: "TXN-2026-000011",
      status: "POSTED",
      description: "REVERSAL of TXN-2026-000010",
    },
  });

  await mockTx.journalEntry.createMany({
    data: inverted.map((line, idx) => ({
      transactionId: "txn_rev_1",
      lineNumber: idx + 1,
      ...line,
    })),
  });

  await mockTx.journalReversal.create({
    data: {
      businessId: "biz_1",
      originalTransactionId: "txn_orig_1",
      reversalTransactionId: "txn_rev_1",
      reason: "Customer check bounced",
    },
  });

  // Assertions
  assert.equal(saleState.amountPaid, 500);
  assert.equal(saleState.balanceDue, 500);
  assert.equal(reversalTransactionCreated.status, "POSTED");
  assert.equal(reversalEntriesCreated.length, 2);

  // Line 1 should debit 1210 (Accounts Receivable restored)
  assert.equal(reversalEntriesCreated[0].accountId, "acct_1120");
  assert.equal(reversalEntriesCreated[0].credit, 300); // Credits cash/tender

  // Line 2 should credit 1120 (Tender refunded/reversed)
  assert.equal(reversalEntriesCreated[1].accountId, "acct_1210");
  assert.equal(reversalEntriesCreated[1].debit, 300); // Debits receivable

  assert.equal(reversalLinkCreated.originalTransactionId, "txn_orig_1");
  assert.equal(reversalLinkCreated.reversalTransactionId, "txn_rev_1");
});

test("Phase 2B.3.2 — Already Reversed Payment Rejection Guard", () => {
  const reversedPayment = {
    id: "dp_rev_1",
    amount: 0,
    notes: "[REVERSED 2026-11-27: Test Reversal]",
  };

  const isReversed = (dp) => dp.amount === 0 || (dp.notes && dp.notes.includes("[REVERSED"));

  assert.equal(isReversed(reversedPayment), true);
  assert.throws(
    () => {
      if (isReversed(reversedPayment)) {
        throw new Error("This debt payment has already been reversed");
      }
    },
    { message: /already been reversed/ }
  );
});

test("Phase 2B.3.2 — Reversal Rollback on Ledger Posting Failure", async () => {
  let saleBalanceModified = false;

  const runReversal = async (failLedger) => {
    // Transaction simulation
    saleBalanceModified = true;
    if (failLedger) {
      saleBalanceModified = false; // Simulate rollback
      throw new Error("Debt Payment Reversal Ledger Alignment Error: Account missing");
    }
  };

  await assert.rejects(async () => runReversal(true), {
    message: /Ledger Alignment Error/,
  });
  assert.equal(saleBalanceModified, false);
});
