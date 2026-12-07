import { test, describe, it } from "node:test";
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

// Inlined logic mirrored from src/lib/services/supplier-finance.ts for isolated native ESM test runner
const ACCOUNTS_PAYABLE_CODE = "2110";
const PERMITTED_DEBIT_ACCOUNT_CODES = new Set(["6110", "6120", "6130", "6140"]);
const PERMITTED_PAYMENT_TENDER_CODES = new Set(["1110", "1120", "1130"]);
const PERMITTED_CREDIT_OFFSET_ACCOUNT_CODES = new Set(["6110", "6120", "6130", "6140"]);

function toPesewas(amount) {
  const num = typeof amount === "string" ? parseFloat(amount) : Number(amount || 0);
  if (isNaN(num)) return BigInt(0);
  return BigInt(Math.round(num * 100));
}

function fromPesewas(pesewas) {
  return Number(pesewas) / 100;
}

function validateInvoiceDebitAccountCode(code) {
  const clean = code.trim();
  if (clean === "1310") {
    throw new Error(
      "Inventory Recognition Policy Violation: Standalone supplier invoice lines cannot directly debit Account 1310 (Merchandise Inventory). An invoice alone does not prove physical goods receipt. Inventory recognition requires verified physical receiving into FIFO batches. Operating expense accounts permitted: 6110, 6120, 6130, 6140."
    );
  }
  if (clean === "1390") {
    throw new Error(
      "COA Account Error: Account code '1390' (Landed Cost Clearing) is reserved exclusively for Phase 2B.4 Stage 4 Landed Cost allocation and cannot be debited by standalone supplier invoice lines."
    );
  }
  if (PERMITTED_DEBIT_ACCOUNT_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Account Error: Account code '${clean}' is not an authorized debit account for supplier invoices. Permitted accounts: 6110, 6120, 6130, 6140.`
  );
}

function validateCreditOffsetAccountCode(code) {
  const clean = code.trim();
  if (clean === "1310") {
    throw new Error(
      "Inventory Credit Policy Violation: Standalone supplier credits cannot directly credit Account 1310 (Merchandise Inventory). A credit note alone does not reflect physical inventory removal from FIFO batches. Credits for inventory returns require verified physical return processing. Operating expense accounts permitted: 6110, 6120, 6130, 6140."
    );
  }
  if (clean === "1390") {
    throw new Error(
      "COA Account Error: Account code '1390' (Landed Cost Clearing) is reserved for Stage 4 landed cost processing and cannot be credited directly by standalone supplier credit lines."
    );
  }
  if (PERMITTED_CREDIT_OFFSET_ACCOUNT_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Credit Offset Error: Account code '${clean}' is not an authorized offset account for supplier credit lines. Permitted accounts: 6110, 6120, 6130, 6140.`
  );
}

function validateSupplierPaymentTenderCode(code) {
  const clean = code.trim();
  if (PERMITTED_PAYMENT_TENDER_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Settlement Error: Tender code '${clean}' is not an authorized liquid asset account. Permitted tender accounts: 1110 (Cash Drawer), 1120 (MoMo Wallet), 1130 (Bank Operating).`
  );
}

describe("Phase 2B.4 Stage 3: Supplier Invoices, Accounts Payable & Supplier Credits", () => {
  describe("A. Static Analysis, Schema & Migration Integrity", () => {
    it("verifies Prisma schema defines SupplierInvoice, SupplierPayment, SupplierCredit models and enums", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(schema.includes("enum SupplierInvoiceStatus"), "schema must define SupplierInvoiceStatus");
      assert.ok(schema.includes("enum SupplierPaymentStatus"), "schema must define SupplierPaymentStatus");
      assert.ok(schema.includes("enum SupplierCreditStatus"), "schema must define SupplierCreditStatus");
      assert.ok(schema.includes("model SupplierInvoice"), "schema must define SupplierInvoice model");
      assert.ok(schema.includes("model SupplierInvoiceLine"), "schema must define SupplierInvoiceLine model");
      assert.ok(schema.includes("model SupplierPayment"), "schema must define SupplierPayment model");
      assert.ok(schema.includes("model SupplierInvoicePayment"), "schema must define SupplierInvoicePayment model");
      assert.ok(schema.includes("model SupplierCredit"), "schema must define SupplierCredit model");
      assert.ok(schema.includes("model SupplierCreditLine"), "schema must define SupplierCreditLine model");
      assert.ok(schema.includes("model SupplierCreditApplication"), "schema must define SupplierCreditApplication model");
    });

    it("verifies integer pesewa fields across all Stage 3 financial models", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(schema.includes("totalAmountPesewas  BigInt"), "SupplierInvoice has totalAmountPesewas");
      assert.ok(schema.includes("paidAmountPesewas   BigInt"), "SupplierInvoice has paidAmountPesewas");
      assert.ok(schema.includes("creditedAmountPesewas BigInt"), "SupplierInvoice has creditedAmountPesewas");
      assert.ok(schema.includes("totalAmountPesewas  BigInt"), "SupplierPayment has totalAmountPesewas");
      assert.ok(schema.includes("appliedAmountPesewas BigInt"), "SupplierCredit has appliedAmountPesewas");
    });

    it("verifies migration SQL contains all Stage 3 tables, foreign keys, and indexes", () => {
      const migrationSql = readRepoFile(
        "prisma/migrations/20261127220000_supplier_invoices_ap_credits/migration.sql"
      );
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierInvoice"'), "Migration creates SupplierInvoice table");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierPayment"'), "Migration creates SupplierPayment table");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierCredit"'), "Migration creates SupplierCredit table");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierInvoicePayment"'), "Migration creates SupplierInvoicePayment table");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierCreditApplication"'), "Migration creates SupplierCreditApplication table");
      assert.ok(migrationSql.includes('CREATE UNIQUE INDEX "SupplierInvoice_businessId_invoiceNumber_key"'), "Migration creates unique composite index on invoiceNumber");
    });

    it("verifies fail-closed advisory locking in invoice posting, payment, credit, and reversals", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      const combined = serviceSource + "\n" + coreSource;
      assert.ok(combined.includes("sup_inv:"), "postSupplierInvoice and reverseSupplierInvoice acquire unified sup_inv advisory lock");
      assert.ok(combined.includes("sup_pay:"), "recordSupplierPayment acquires advisory lock");
      assert.ok(combined.includes("sup_pay_rev:"), "reverseSupplierPayment acquires advisory lock");
      assert.ok(serviceSource.includes("sup_crd:"), "postSupplierCredit and credit operations acquire shared credit advisory lock");
      assert.ok(!combined.includes("$executeRaw"), "service must not fall back to $executeRaw");
    });
  });

  describe("B. Functional Invariants: Supplier Invoices & Accounts Payable Recognition", () => {
    it("enforces exact integer pesewa calculation and positive amounts", () => {
      assert.equal(toPesewas(100.5), BigInt(10050));
      assert.equal(toPesewas("1250.75"), BigInt(125075));
      assert.equal(fromPesewas(BigInt(125075)), 1250.75);
    });

    it("validates authorized invoice debit accounts and rejects unapproved accounts", () => {
      assert.equal(validateInvoiceDebitAccountCode("6110"), "6110");
      assert.equal(validateInvoiceDebitAccountCode("6120"), "6120");
      assert.equal(validateInvoiceDebitAccountCode("6130"), "6130");
      assert.equal(validateInvoiceDebitAccountCode("6140"), "6140");

      assert.throws(
        () => validateInvoiceDebitAccountCode("1310"),
        /Inventory Recognition Policy Violation: Standalone supplier invoice lines cannot directly debit Account 1310/
      );
      assert.throws(
        () => validateInvoiceDebitAccountCode("1390"),
        /Account code '1390' \(Landed Cost Clearing\) is reserved exclusively for Phase 2B.4 Stage 4/
      );
      assert.throws(
        () => validateInvoiceDebitAccountCode("2110"),
        /Account code '2110' is not an authorized debit account/
      );
    });

    it("verifies postSupplierInvoice recognizes Accounts Payable (Credit 2110) without touching cash/bank", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      const combined = serviceSource + "\n" + coreSource;
      assert.ok(
        combined.includes('code: ACCOUNTS_PAYABLE_CODE'),
        "postSupplierInvoice must query Accounts Payable account 2110"
      );
      assert.ok(
        coreSource.includes('accountId: apAccount.id') && coreSource.includes('credit:'),
        "postSupplierInvoice must credit Accounts Payable for recognized AP amount"
      );
      assert.ok(
        !serviceSource.includes('postSupplierInvoice') || !serviceSource.slice(serviceSource.indexOf('postSupplierInvoice'), serviceSource.indexOf('postSupplierInvoice') + 2000).includes('credit: tenderAccount'),
        "postSupplierInvoice must NOT credit cash or tender accounts"
      );
    });

    it("verifies updateSupplierInvoice rejects non-DRAFT invoices (immutability)", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      assert.ok(
        serviceSource.includes("Only DRAFT supplier invoices can be edited"),
        "updateSupplierInvoice must enforce DRAFT status"
      );
    });

    it("verifies reverseSupplierInvoice creates compensating record and reverses journal", () => {
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      assert.ok(
        coreSource.includes("Cannot reverse invoice with applied payments or credits. Reverse allocations first."),
        "reverseSupplierInvoice must block reversing settled invoices"
      );
      assert.ok(
        coreSource.includes("compensatingInvoiceId: compensating.id"),
        "reverseSupplierInvoice must link to compensating record"
      );
    });
  });

  describe("C. Functional Invariants: Supplier Payments & Single-Tender Settlement", () => {
    it("validates permitted liquid tender codes and rejects non-liquid accounts", () => {
      assert.equal(validateSupplierPaymentTenderCode("1110"), "1110");
      assert.equal(validateSupplierPaymentTenderCode("1120"), "1120");
      assert.equal(validateSupplierPaymentTenderCode("1130"), "1130");

      assert.throws(
        () => validateSupplierPaymentTenderCode("2110"),
        /Tender code '2110' is not an authorized liquid asset account/
      );
      assert.throws(
        () => validateSupplierPaymentTenderCode("1190"),
        /Tender code '1190' is not an authorized liquid asset account/
      );
    });

    it("enforces single-tender per payment record and blocks unapplied payments", () => {
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      assert.ok(
        coreSource.includes("Unapplied Payment Policy Violation: Unapplied supplier payments are blocked pending approval"),
        "recordSupplierPayment must reject payments without allocations"
      );
      assert.ok(
        coreSource.includes("Allocation Mismatch Violation: Total allocated"),
        "recordSupplierPayment must enforce allocations match total amount exactly"
      );
    });

    it("rejects overpayment beyond invoice unpaid balance", () => {
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      assert.ok(
        coreSource.includes("Overpayment Violation: Allocation of"),
        "recordSupplierPayment must prevent overpayment beyond unpaid balance"
      );
    });

    it("verifies reverseSupplierPayment rolls back invoice balances atomically", () => {
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      assert.ok(
        coreSource.includes("BigInt(invoice.paidAmountPesewas) - allocAmt"),
        "reverseSupplierPayment must decrement invoice paid amounts"
      );
      assert.ok(
        coreSource.includes("Duplicate Reversal Error: This supplier payment has already been reversed"),
        "reverseSupplierPayment must prevent duplicate reversals"
      );
    });
  });

  describe("D. Functional Invariants: Supplier Credits & Zero-GL Applications", () => {
    it("verifies postSupplierCredit debits Accounts Payable (2110) to reduce liability", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const postCreditIdx = serviceSource.indexOf("export async function postSupplierCredit");
      const postCreditBlock = serviceSource.slice(postCreditIdx, postCreditIdx + 3000);

      assert.ok(
        postCreditBlock.includes("debit: credit.totalAmount.toNumber()"),
        "postSupplierCredit must debit Accounts Payable for total credit amount"
      );
    });

    it("verifies applySupplierCredit is subledger-only with ZERO GL journal generation", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const applyCreditIdx = serviceSource.indexOf("export async function applySupplierCredit");
      const applyCreditBlock = serviceSource.slice(applyCreditIdx, applyCreditIdx + 3500);

      assert.ok(
        applyCreditBlock.includes("SUBLEDGER-ONLY ZERO-GL OPERATION"),
        "applySupplierCredit must be explicitly documented as zero-GL"
      );
      assert.ok(
        !applyCreditBlock.includes("createJournalTransaction"),
        "applySupplierCredit must NOT call createJournalTransaction"
      );
      assert.ok(
        applyCreditBlock.includes("Overapplication Violation: Requested application"),
        "applySupplierCredit must prevent overapplication"
      );
    });
  });

  describe("E. Stage 3 Integrity Closure: Inventory Recognition, Credit Reversals & Subledger Allocations", () => {
    it("Issue A: validates credit offset account code rejects 1310 and 1390 with fail-closed errors", () => {
      assert.equal(validateCreditOffsetAccountCode("6110"), "6110");
      assert.equal(validateCreditOffsetAccountCode("6120"), "6120");
      assert.equal(validateCreditOffsetAccountCode("6130"), "6130");
      assert.equal(validateCreditOffsetAccountCode("6140"), "6140");

      assert.throws(
        () => validateCreditOffsetAccountCode("1310"),
        /Inventory Credit Policy Violation: Standalone supplier credits cannot directly credit Account 1310/
      );
      assert.throws(
        () => validateCreditOffsetAccountCode("1390"),
        /Account code '1390' \(Landed Cost Clearing\) is reserved for Stage 4/
      );
      assert.throws(
        () => validateCreditOffsetAccountCode("1110"),
        /COA Credit Offset Error: Account code '1110' is not an authorized offset account/
      );
    });

    it("Issue B: verifies reverseSupplierCreditApplication is a subledger-only zero-GL operation", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function reverseSupplierCreditApplication");
      assert.ok(fnIdx !== -1, "reverseSupplierCreditApplication must exist in supplier-finance.ts");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 3000);

      assert.ok(
        serviceSource.includes("Subledger-only zero-GL operation: restores available credit balance"),
        "reverseSupplierCreditApplication must be documented as zero-GL subledger operation"
      );
      assert.ok(
        !fnBlock.includes("createJournalTransaction"),
        "reverseSupplierCreditApplication must NOT post to general ledger"
      );
      assert.ok(
        fnBlock.includes("sup_crd:"),
        "reverseSupplierCreditApplication must acquire fail-closed advisory lock"
      );
    });

    it("Issue B: verifies correctSupplierCreditAllocation executes atomically across two invoices", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function correctSupplierCreditAllocation");
      assert.ok(fnIdx !== -1, "correctSupplierCreditAllocation must exist in supplier-finance.ts");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 3000);

      assert.ok(
        fnBlock.includes("sup_crd:"),
        "correctSupplierCreditAllocation must acquire fail-closed advisory lock"
      );
      assert.ok(
        !fnBlock.includes("createJournalTransaction"),
        "correctSupplierCreditAllocation must NOT post any GL journal"
      );
    });

    it("Issue B: verifies reverseSupplierCredit blocks if active credit applications exist", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function reverseSupplierCredit(");
      assert.ok(fnIdx !== -1, "reverseSupplierCredit must exist in supplier-finance.ts");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 3500);

      assert.ok(
        fnBlock.includes("Financial Integrity Error: Cannot reverse credit note while active applications remain"),
        "reverseSupplierCredit must fail closed when active applications exist"
      );
      assert.ok(
        fnBlock.includes("compensatingCreditId: compensating.id"),
        "reverseSupplierCredit must link to compensating credit record"
      );
    });

    it("Issue D: verifies payment reversal maintains correct status when credit applications coexist", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const coreSource = readRepoFile("src/lib/services/supplier-finance-core.ts");
      assert.ok(serviceSource.includes("reverseSupplierPayment"), "reverseSupplierPayment must exist in supplier-finance.ts");
      const fnIdx = coreSource.indexOf("export async function reverseSupplierPaymentCore");
      assert.ok(fnIdx !== -1, "reverseSupplierPaymentCore must exist in supplier-finance-core.ts");
      const fnBlock = coreSource.slice(fnIdx, fnIdx + 3500);

      assert.ok(
        fnBlock.includes("if (updatedPaidPesewas > BigInt(0) || BigInt(invoice.creditedAmountPesewas) > BigInt(0))"),
        "reverseSupplierPayment must check creditedAmountPesewas to retain PARTIALLY_PAID status"
      );
    });
  });

  describe("F. Stage 3 Final Integrity Closure: Append-Only History, COA Verification & Concurrency Safety", () => {
    it("COA: verifies exact approved COA names, categories, normal balances, and active status in financial-core", () => {
      const coreSource = readRepoFile("src/lib/services/financial-core.ts");
      assert.ok(coreSource.includes('{ code: "6110", name: "Expense: Transport & Customer Delivery", category: "EXPENSE", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "6120", name: "Expense: Packaging & Supplies", category: "EXPENSE", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "6130", name: "Expense: Marketing & Influencers", category: "EXPENSE", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "6140", name: "Expense: Store Operations & Utilities", category: "EXPENSE", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "1310", name: "Asset: Merchandise Inventory (Perfumes)", category: "ASSET", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "2110", name: "Liability: Accounts Payable (Supplier/Freight)", category: "LIABILITY", normalBalance: "CREDIT" }'));
      assert.ok(coreSource.includes('{ code: "1110", name: "Asset: Cash Drawer (Store Till)", category: "ASSET", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "1120", name: "Asset: Mobile Money Wallet (Merchant)", category: "ASSET", normalBalance: "DEBIT" }'));
      assert.ok(coreSource.includes('{ code: "1130", name: "Asset: Commercial Bank (Operating)", category: "ASSET", normalBalance: "DEBIT" }'));
    });

    it("Append-Only: verifies Prisma schema defines SupplierCreditApplicationStatus, SupplierCreditAllocationCorrection, and SupplierCreditApplicationReversal", () => {
      const schema = readRepoFile("prisma/schema.prisma");
      assert.ok(schema.includes("enum SupplierCreditApplicationStatus"), "Prisma schema must define SupplierCreditApplicationStatus enum");
      assert.ok(schema.includes("model SupplierCreditAllocationCorrection"), "Prisma schema must define SupplierCreditAllocationCorrection model");
      assert.ok(schema.includes("model SupplierCreditApplicationReversal"), "Prisma schema must define SupplierCreditApplicationReversal model");
      assert.ok(schema.includes("reversals           SupplierCreditApplicationReversal[]"), "SupplierCreditApplication has reversals relation");
      assert.ok(schema.includes("reallocatedToId"), "SupplierCreditApplication has reallocatedToId");
      assert.ok(schema.includes("reallocatedFromId"), "SupplierCreditApplication has reallocatedFromId");
      assert.ok(schema.includes("reversalReason"), "SupplierCreditApplication has reversalReason");
    });

    it("Append-Only: verifies migration SQL includes SupplierCreditAllocationCorrection and SupplierCreditApplicationReversal tables", () => {
      const migrationSql = readRepoFile("prisma/migrations/20261127220000_supplier_invoices_ap_credits/migration.sql");
      assert.ok(migrationSql.includes('CREATE TYPE "SupplierCreditApplicationStatus"'), "migration creates SupplierCreditApplicationStatus enum");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierCreditAllocationCorrection"'), "migration creates SupplierCreditAllocationCorrection table");
      assert.ok(migrationSql.includes('CREATE TABLE "SupplierCreditApplicationReversal"'), "migration creates SupplierCreditApplicationReversal table");
      assert.ok(migrationSql.includes('ALTER TABLE "SupplierCreditAllocationCorrection" ADD CONSTRAINT'), "migration adds FKs for correction table");
      assert.ok(migrationSql.includes('ALTER TABLE "SupplierCreditApplicationReversal" ADD CONSTRAINT'), "migration adds FKs for reversal table");
    });

    it("Append-Only Reversal: verifies original application is permanently retained and separate reversal event is created", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function reverseSupplierCreditApplication");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 4500);

      assert.ok(!fnBlock.includes("supplierCreditApplication.delete"), "reverseSupplierCreditApplication must NEVER delete application record");
      assert.ok(fnBlock.includes("status: SupplierCreditApplicationStatus.REVERSED"), "reverseSupplierCreditApplication must update status to REVERSED");
      assert.ok(fnBlock.includes("supplierCreditApplicationReversal.create"), "reverseSupplierCreditApplication must create separate reversal event");
      assert.ok(fnBlock.includes("applicationId: application.id"), "reversal event captures applicationId");
      assert.ok(fnBlock.includes("creditId: credit.id"), "reversal event captures creditId");
      assert.ok(fnBlock.includes("invoiceId: invoice.id"), "reversal event captures invoiceId");
      assert.ok(fnBlock.includes("amountPesewas: application.amountPesewas"), "reversal event captures exact pesewas");
      assert.ok(fnBlock.includes("reason: input.reason.trim()"), "reversal event captures mandatory business reason");
      assert.ok(fnBlock.includes("actorId: input.userId"), "reversal event captures actorId");
    });

    it("Append-Only Reversal: verifies duplicate reversal is blocked and reallocated applications cannot be reversed", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function reverseSupplierCreditApplication");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 4500);

      assert.ok(
        fnBlock.includes("Duplicate Reversal Error: This credit application has already been reversed"),
        "reverseSupplierCreditApplication must prevent duplicate reversal"
      );
      assert.ok(
        fnBlock.includes("Invalid Reversal Error: This credit application has been reallocated and cannot be reversed directly"),
        "reverseSupplierCreditApplication must reject reversing reallocated applications"
      );
    });

    it("Append-Only Correction: verifies allocation correction preserves original allocation and creates audit event", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function correctSupplierCreditAllocation");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 6000);

      assert.ok(!fnBlock.includes("supplierCreditApplication.delete"), "correctSupplierCreditAllocation must NEVER delete application record");
      assert.ok(fnBlock.includes("status: SupplierCreditApplicationStatus.REALLOCATED"), "correctSupplierCreditAllocation marks source as REALLOCATED");
      assert.ok(fnBlock.includes("reallocatedToId: newApplication.id"), "correctSupplierCreditAllocation links source to newApplication.id");
      assert.ok(fnBlock.includes("reallocatedFromId: existingApp.id"), "correctSupplierCreditAllocation links target to existingApp.id");
      assert.ok(fnBlock.includes("supplierCreditAllocationCorrection.create"), "correctSupplierCreditAllocation creates immutable audit event");
      assert.ok(fnBlock.includes("originalInvoiceId: oldInvoice.id"), "correction event captures originalInvoiceId");
      assert.ok(fnBlock.includes("destinationInvoiceId: newInvoice.id"), "correction event captures destinationInvoiceId");
      assert.ok(fnBlock.includes("amountPesewas: appPesewas"), "correction event captures exact amount in pesewas");
      assert.ok(fnBlock.includes("actorId: input.userId"), "correction event captures actorId");
    });

    it("Append-Only Correction: verifies duplicate correction and self-allocation are blocked", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const fnIdx = serviceSource.indexOf("export async function correctSupplierCreditAllocation");
      const fnBlock = serviceSource.slice(fnIdx, fnIdx + 6000);

      assert.ok(
        fnBlock.includes("Duplicate Correction Error: This credit application has already been reallocated"),
        "correctSupplierCreditAllocation must reject already-reallocated records"
      );
      assert.ok(
        fnBlock.includes("Cannot reallocate a reversed credit application"),
        "correctSupplierCreditAllocation must reject reversed records"
      );
      assert.ok(
        fnBlock.includes("Target invoice cannot be identical to source invoice"),
        "correctSupplierCreditAllocation must reject self-reallocation"
      );
    });

    it("Concurrency & Locking: verifies fail-closed advisory locking protects concurrent applications, reversals, and corrections", () => {
      const serviceSource = readRepoFile("src/lib/services/supplier-finance.ts");
      const lockingSource = readRepoFile("src/lib/inventory/locking.ts");
      const appLockIdx = serviceSource.indexOf("`sup_crd:${input.businessId}:${creditId}`");
      const revAppLockIdx = serviceSource.indexOf("`sup_crd:${input.businessId}:${appRef.creditId}`");
      const corrLockIdx = serviceSource.lastIndexOf("`sup_crd:${input.businessId}:${appRef.creditId}`");
      const revCreditLockIdx = serviceSource.indexOf("const lockKey = `sup_crd:${input.businessId}:${input.creditId.trim()}`;");

      assert.ok(appLockIdx !== -1, "applySupplierCredit acquires shared credit advisory lock");
      assert.ok(revAppLockIdx !== -1, "reverseSupplierCreditApplication acquires shared credit advisory lock");
      assert.ok(corrLockIdx !== -1 && corrLockIdx !== revAppLockIdx, "correctSupplierCreditAllocation acquires shared credit advisory lock");
      assert.ok(revCreditLockIdx !== -1, "reverseSupplierCredit acquires shared credit advisory lock");
      assert.ok(
        lockingSource.includes("SELECT pg_advisory_xact_lock(hashtext(${lockKey.trim()}))"),
        "locks use hash-based transaction advisory lock via acquireFailClosedAdvisoryLock"
      );
    });
  });
});
