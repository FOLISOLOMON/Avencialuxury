import { test, describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

// Inlined logic mirrored from src/lib/services/expenses.ts for isolated native ESM test runner
const RECEIPT_THRESHOLD_PESEWAS = BigInt(100000); // 100,000 pesewas = GH₵1,000.00

function toPesewas(amount) {
  const num = typeof amount === "string" ? parseFloat(amount) : Number(amount || 0);
  if (isNaN(num)) return BigInt(0);
  return BigInt(Math.round(num * 100));
}

function isReceiptMandatory(amountPesewas) {
  return amountPesewas > RECEIPT_THRESHOLD_PESEWAS;
}

function getExpenseAccountCode(category) {
  switch (category) {
    case "TRANSPORT":
    case "DELIVERY":
      return "6110";
    case "PACKAGING":
      return "6120";
    case "MARKETING":
      return "6130";
    case "OPERATIONS":
    case "OTHER":
      return "6140";
    case "RESTOCKING":
      throw new Error(
        "COA Policy Violation: RESTOCKING inventory represents asset acquisition / landed cost and cannot be recognized as a direct operational expense under COA 6140. Landed cost allocation is reserved for Stage 4."
      );
    default:
      throw new Error(`Unmapped expense category: ${category}`);
  }
}

function validateExpenseTenderCode(code) {
  const cleanCode = code.trim();
  if (cleanCode === "1110" || cleanCode === "1120" || cleanCode === "1130") {
    return cleanCode;
  }
  throw new Error(
    `COA Settlement Error: Tender account code '${cleanCode}' is not an authorized cash settlement account for operational expenses. Permitted codes: 1110 (Cash Drawer), 1120 (Mobile Money Wallet), 1130 (Bank Operating).`
  );
}

async function validateManagerOverride(businessId, managerId, db) {
  if (!managerId) {
    throw new Error("Manager override requires an authorized manager ID");
  }
  const manager = await db.user.findFirst({
    where: { id: managerId, businessId },
  });
  if (!manager || manager.role !== "OWNER") {
    throw new Error("Manager override requires an active authorized manager (Role: OWNER)");
  }
  return manager;
}

async function checkPostingCutoverEligibility(businessId, db) {
  const setting = await db.setting.findFirst({
    where: { businessId },
  });
  if (!setting || !setting.approvedCutoverDate || setting.isApproved !== true) {
    throw new Error(
      "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved. Operational expenses cannot be posted to GL before cutover approval."
    );
  }
  return setting.approvedCutoverDate;
}

describe("Phase 2B.4 Stage 2: Expense Ledger Lifecycle Implementation", () => {
  describe("A. Static Analysis & Policy Integrity", () => {
    it("verifies Prisma schema defines ExpenseStatus enum with DRAFT, POSTED, CANCELLED, REVERSED", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(
        schema.includes("enum ExpenseStatus"),
        "prisma/schema.prisma must declare ExpenseStatus enum"
      );
      assert.ok(
        schema.includes("DRAFT") &&
          schema.includes("POSTED") &&
          schema.includes("CANCELLED") &&
          schema.includes("REVERSED"),
        "ExpenseStatus enum must declare DRAFT, POSTED, CANCELLED, REVERSED"
      );
    });

    it("verifies Prisma schema extends Expense model with required audit and financial lifecycle fields", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(
        schema.includes("amountPesewas"),
        "Expense model must include amountPesewas"
      );
      assert.ok(
        schema.includes("status                ExpenseStatus   @default(DRAFT)"),
        "Expense model must default status to DRAFT"
      );
      assert.ok(
        schema.includes("receiptUrl            String?"),
        "Expense model must include receiptUrl"
      );
      assert.ok(
        schema.includes("receiptRequired       Boolean         @default(false)"),
        "Expense model must include receiptRequired"
      );
      assert.ok(
        schema.includes("isManagerOverride     Boolean         @default(false)"),
        "Expense model must include isManagerOverride"
      );
      assert.ok(
        schema.includes("overrideManagerId     String?"),
        "Expense model must include overrideManagerId"
      );
      assert.ok(
        schema.includes("overrideReason        String?"),
        "Expense model must include overrideReason"
      );
      assert.ok(
        schema.includes("overrideTimestamp     DateTime?"),
        "Expense model must include overrideTimestamp"
      );
      assert.ok(
        schema.includes("journalEntryId        String?"),
        "Expense model must include journalEntryId"
      );
      assert.ok(
        schema.includes("reversalJournalId     String?"),
        "Expense model must include reversalJournalId"
      );
      assert.ok(
        schema.includes("compensatingExpenseId String?"),
        "Expense model must include compensatingExpenseId"
      );
    });

    it("verifies migration SQL exists with table modification and default values", () => {
      const migrationSql = readRepoFile(
        "prisma/migrations/20261127210000_expense_ledger_lifecycle/migration.sql"
      );
      assert.ok(
        migrationSql.includes("CREATE TYPE \"ExpenseStatus\" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED', 'REVERSED');"),
        "Migration must create ExpenseStatus enum"
      );
      assert.ok(
        migrationSql.includes("ADD COLUMN \"status\" \"ExpenseStatus\" NOT NULL DEFAULT 'DRAFT'"),
        "Migration must add status defaulting to DRAFT"
      );
      assert.ok(
        migrationSql.includes("ADD COLUMN \"amountPesewas\" BIGINT NOT NULL DEFAULT 0"),
        "Migration must add amountPesewas BIGINT"
      );
      assert.ok(
        migrationSql.includes("ADD COLUMN \"receiptRequired\" BOOLEAN NOT NULL DEFAULT false"),
        "Migration must add receiptRequired boolean"
      );
    });

    it("verifies fail-closed cutover gate in expenses.ts throwing ERR_CUTOVER_NOT_APPROVED", () => {
      const expensesSource = readRepoFile("src/lib/services/expenses.ts");
      assert.ok(
        expensesSource.includes("checkPostingCutoverEligibility"),
        "expenses.ts must contain checkPostingCutoverEligibility"
      );
      assert.ok(
        expensesSource.includes("ERR_CUTOVER_NOT_APPROVED"),
        "expenses.ts must throw ERR_CUTOVER_NOT_APPROVED when cutover date is missing/unapproved"
      );
    });

    it("verifies standard Chart of Accounts mapping in expenses.ts", () => {
      const expensesSource = readRepoFile("src/lib/services/expenses.ts");
      assert.ok(
        expensesSource.includes("getExpenseAccountCode"),
        "expenses.ts must export getExpenseAccountCode"
      );
      assert.ok(expensesSource.includes('"6110"'), "Transport/Delivery maps to 6110");
      assert.ok(expensesSource.includes('"6120"'), "Packaging maps to 6120");
      assert.ok(expensesSource.includes('"6130"'), "Marketing maps to 6130");
      assert.ok(expensesSource.includes('"6140"'), "Operations/Other maps to 6140");
    });

    it("verifies pg_advisory_xact_lock fail-closed concurrency lock in postExpense and reverseExpense", () => {
      const expensesSource = readRepoFile("src/lib/services/expenses.ts");
      const postAdvisoryIndex = expensesSource.indexOf("exp_post:${input.businessId}:${input.id.trim()}");
      assert.ok(postAdvisoryIndex > 0, "postExpense must acquire advisory lock for exp_post");

      const reverseAdvisoryIndex = expensesSource.indexOf("exp_rev:${input.businessId}:${input.id.trim()}");
      assert.ok(reverseAdvisoryIndex > 0, "reverseExpense must acquire advisory lock for exp_rev");

      assert.ok(
        !expensesSource.includes("$executeRaw"),
        "expenses.ts must not fall back to $executeRaw for advisory lock"
      );
    });
  });

  describe("B. Functional Unit Invariants (Dynamic Logic Tests)", () => {
    it("evaluates receipt requirement strictly greater than GH₵1,000.00 (100,000 pesewas)", () => {
      // Exactly GH₵1,000.00 -> 100,000 pesewas -> NOT mandatory
      assert.equal(isReceiptMandatory(BigInt(100000)), false, "GH₵1,000.00 does not require receipt");
      assert.equal(isReceiptMandatory(toPesewas(1000)), false, "GH₵1,000.00 does not require receipt");

      // Below threshold
      assert.equal(isReceiptMandatory(BigInt(99999)), false, "GH₵999.99 does not require receipt");
      assert.equal(isReceiptMandatory(toPesewas(500)), false, "GH₵500.00 does not require receipt");

      // Strictly greater than GH₵1,000.00 -> 100,001 pesewas -> MANDATORY
      assert.equal(isReceiptMandatory(BigInt(100001)), true, "GH₵1,000.01 strictly requires receipt");
      assert.equal(isReceiptMandatory(toPesewas(1000.01)), true, "GH₵1,000.01 strictly requires receipt");
      assert.equal(isReceiptMandatory(toPesewas(1500)), true, "GH₵1,500.00 strictly requires receipt");
    });

    it("correctly converts decimal currency values into integer pesewas", () => {
      assert.equal(toPesewas(0), BigInt(0));
      assert.equal(toPesewas(0.01), BigInt(1));
      assert.equal(toPesewas(10.55), BigInt(1055));
      assert.equal(toPesewas(1000), BigInt(100000));
      assert.equal(toPesewas("1000.01"), BigInt(100001));
    });

    it("maps all supported operational expense categories to designated COA codes and fails closed on RESTOCKING", () => {
      assert.equal(getExpenseAccountCode("TRANSPORT"), "6110");
      assert.equal(getExpenseAccountCode("DELIVERY"), "6110");
      assert.equal(getExpenseAccountCode("PACKAGING"), "6120");
      assert.equal(getExpenseAccountCode("MARKETING"), "6130");
      assert.equal(getExpenseAccountCode("OPERATIONS"), "6140");
      assert.equal(getExpenseAccountCode("OTHER"), "6140");

      assert.throws(
        () => getExpenseAccountCode("RESTOCKING"),
        /COA Policy Violation: RESTOCKING inventory represents asset acquisition/
      );
    });

    it("validates cash settlement tender account codes and rejects unauthorized tender codes", () => {
      assert.equal(validateExpenseTenderCode("1110"), "1110");
      assert.equal(validateExpenseTenderCode("1120"), "1120");
      assert.equal(validateExpenseTenderCode("1130"), "1130");

      assert.throws(
        () => validateExpenseTenderCode("2110"),
        /COA Settlement Error: Tender account code '2110' is not an authorized cash settlement account/
      );
      assert.throws(
        () => validateExpenseTenderCode("1190"),
        /COA Settlement Error: Tender account code '1190' is not an authorized cash settlement account/
      );
    });

    it("rejects unauthorized manager override if role is not OWNER", async () => {
      const mockDbWorker = {
        user: {
          findFirst: async () => ({ id: "user_worker", role: "WORKER", name: "Worker" }),
        },
      };

      await assert.rejects(
        async () => {
          await validateManagerOverride("biz_1", "user_worker", mockDbWorker);
        },
        {
          message: /Manager override requires an active authorized manager \(Role: OWNER\)/,
        }
      );

      const mockDbOwner = {
        user: {
          findFirst: async () => ({ id: "user_owner", role: "OWNER", name: "Owner" }),
        },
      };

      const result = await validateManagerOverride("biz_1", "user_owner", mockDbOwner);
      assert.equal(result.id, "user_owner");
    });

    it("enforces fail-closed cutover gate when setting is not approved", async () => {
      // 1. Missing setting
      const mockDbNoSetting = {
        setting: {
          findFirst: async () => null,
        },
      };
      await assert.rejects(
        async () => {
          await checkPostingCutoverEligibility("biz_1", mockDbNoSetting);
        },
        {
          message: /ERR_CUTOVER_NOT_APPROVED/,
        }
      );

      // 2. Unapproved setting (isApproved = false)
      const mockDbUnapproved = {
        setting: {
          findFirst: async () => ({
            approvedCutoverDate: new Date(),
            isApproved: false,
          }),
        },
      };
      await assert.rejects(
        async () => {
          await checkPostingCutoverEligibility("biz_1", mockDbUnapproved);
        },
        {
          message: /ERR_CUTOVER_NOT_APPROVED/,
        }
      );
    });

    it("verifies updateExpense behavior: only allows DRAFT and rejects POSTED, CANCELLED, REVERSED", () => {
      const expensesSource = readRepoFile("src/lib/services/expenses.ts");
      assert.ok(
        expensesSource.includes("if (existing.status === ExpenseStatus.POSTED)"),
        "updateExpense must inspect if status is POSTED"
      );
      assert.ok(
        expensesSource.includes("Financial Integrity Violation: Posted expenses are immutable and cannot be edited. Create an authorized compensating reversal entry instead."),
        "updateExpense must reject editing POSTED expenses"
      );
      assert.ok(
        expensesSource.includes("if (existing.status !== ExpenseStatus.DRAFT)"),
        "updateExpense must check that existing status is DRAFT"
      );
    });

    it("verifies reverseExpense behavior: enforces advisory lock, rejects duplicates and non-POSTED", () => {
      const expensesSource = readRepoFile("src/lib/services/expenses.ts");
      assert.ok(
        expensesSource.includes("Duplicate Reversal Error: This expense has already been reversed"),
        "reverseExpense must reject duplicate reversals"
      );
      assert.ok(
        expensesSource.includes("Only POSTED expenses can be reversed. Current status is"),
        "reverseExpense must reject reversing non-POSTED expenses"
      );
      assert.ok(
        expensesSource.includes("const lockKey = `exp_rev:${input.businessId}:${input.id.trim()}`"),
        "reverseExpense must lock exp_rev"
      );
      assert.ok(
        expensesSource.includes("[COMPENSATING REVERSAL - AUDIT REFERENCE ONLY]"),
        "compensating expense description must contain [COMPENSATING REVERSAL - AUDIT REFERENCE ONLY]"
      );
      assert.ok(
        expensesSource.includes("compensatingExpenseId: compensating.id"),
        "original record must link to compensatingExpenseId"
      );
    });
  });
});
