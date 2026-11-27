# AVENCIA 2.0 — PHASE 2B.4 STAGE 2 COMPLETION REPORT
## EXPENSE LEDGER LIFECYCLE IMPLEMENTATION

**Project:** Avencia 2.0  
**Phase:** 2B.4 — Expenses, AP & Landed Cost  
**Stage:** 2 of 6  
**Stage Title:** Expense Ledger Lifecycle  
**Workspace:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`  
**Primary Workspace:** `D:\Projects\Avencia Project` (Strictly untouched & verified)  
**Author:** Senior Financial Systems Engineer, TypeScript/Next.js Architect, PostgreSQL Transaction Engineer and Accounting Systems Specialist  
**Date:** 2026-11-27  

---

## 1. PRE-FLIGHT VERIFICATION & COMMIT ANCESTRY

Before any implementation commenced, the workspace, active branch, and full commit ancestry were inspected and verified against the product owner instructions:

- **Isolated Workspace:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`
- **Primary Workspace Verification:** `D:\Projects\Avencia Project` verified pristine (no tracked modifications).
- **Active Branch:** `phase-2b-3-4-advisory-lock-fail-closed`
- **Accepted Baseline Commit:** `008b94af2bd14dae308dcfc83cec16f4bd63964b`
- **Stage 1 Implementation & Acceptance Commits:**
  1. `39a80c63d91e40294627156f3d110c8738efbb07` — `feat(phase-2b.4-stage-1): implement batch first-sale tracking and deterministic inventory lock hierarchy`
  2. `799082da04fb9be92c88f4b865d8ed365c344662` — `fix(phase-2b.4-stage-1): integrity closure for batch historical eligibility, timestamp semantics, and advisory locking`
  3. `9611c24e8d3b817e6b42f27bf5682eaade50994a` — `fix(phase-2b.4-stage-1): final acceptance check - batch initialization paths and consistency constraint`
- **Reported Hash Discrepancy Note:** The hash `38d15a513ec26c06b24d7c661bb5079a40879685` was referenced in an intermediate markdown report draft; the actual committed Git tree on `phase-2b-3-4-advisory-lock-fail-closed` contains `799082d` followed by `9611c24` (verified via `git log`). Current HEAD prior to Stage 2 was verified as `9611c24e8d3b817e6b42f27bf5682eaade50994a`.

---

## 2. SCHEMA AND MIGRATION IMPLEMENTATION

### 2.1 Prisma Schema (`prisma/schema.prisma`)
The `Expense` data model was extended with complete lifecycle states, integer currency tracking, audit metadata, and double-entry General Ledger linkages:

- **Enum `ExpenseStatus`:**
  - `DRAFT`: Newly recorded expenses, editable before posting.
  - `POSTED`: Formally posted to the General Ledger; immutable.
  - `CANCELLED`: Discarded draft expense; no GL impact.
  - `REVERSED`: Reversed posted expense via an auditable compensating transaction.
- **Fields Added to `model Expense`:**
  - `amountPesewas BigInt @default(0)`: Integer currency unit avoiding IEEE 754 floating-point inaccuracies.
  - `status ExpenseStatus @default(DRAFT)`: Strict status machine.
  - `receiptUrl String?`: Storage link to verified expense receipt / proof of payment.
  - `receiptRequired Boolean @default(false)`: Flag indicating whether receipt was mandatory (> GH₵1,000.00).
  - `isManagerOverride Boolean @default(false)`: Flag indicating manager exemption from missing receipt.
  - `overrideManagerId String?`: Identifier of the authorizing manager (`Role: OWNER`).
  - `overrideReason String?`: Business justification for missing receipt.
  - `overrideTimestamp DateTime?`: Exact timestamp of the manager override.
  - `createdById String?`: Creator user ID.
  - `postedAt DateTime?`: Timestamp when expense was posted to GL.
  - `postedById String?`: User ID who posted the expense.
  - `journalEntryId String?`: Foreign key reference to `JournalTransaction` in the GL.
  - `reversalReason String?`: Reason for reversing the posted expense.
  - `reversedAt DateTime?`: Timestamp of reversal.
  - `reversedById String?`: User ID who initiated reversal.
  - `reversalJournalId String?`: Foreign key reference to compensating `JournalTransaction`.
  - `compensatingExpenseId String?`: ID of the newly generated compensating `Expense` record.
- **Index:** `@@index([businessId, status])` for fast tenant-scoped status filtering.

### 2.2 SQL Migration (`prisma/migrations/20261127210000_expense_ledger_lifecycle/migration.sql`)
A forward-compatible, non-destructive migration was created:
- Creates enum type `"ExpenseStatus"`.
- Adds columns with safe defaults (`status DEFAULT 'DRAFT'`, `amountPesewas DEFAULT 0`).
- Backfills `amountPesewas` from existing historical `amount` using `CAST(ROUND("amount" * 100) AS BIGINT)`.
- Adds composite index `"Expense_businessId_status_idx"`.

---

## 3. STRICT RECEIPT REQUIREMENT RULE

Per approved accounting policy, receipts are mandatory strictly when:
$$\text{expense amount in pesewas} > 100,000 \quad (\text{strictly } > \text{GH₵1,000.00})$$

- **Threshold Semantics:**
  - `GH₵1,000.00` (100,000 pesewas) $\longrightarrow$ Receipt is **NOT mandatory**.
  - `GH₵1,000.01` (100,001 pesewas) $\longrightarrow$ Receipt is **MANDATORY**.
- **Implementation in `src/lib/services/expenses.ts`:**
  ```typescript
  export const RECEIPT_THRESHOLD_PESEWAS = BigInt(100000); // 100,000 pesewas = GH₵1,000.00

  export function isReceiptMandatory(amountPesewas: bigint): boolean {
    return amountPesewas > RECEIPT_THRESHOLD_PESEWAS;
  }
  ```
- **Validation Guard:**
  When `isReceiptMandatory` returns `true`:
  - Either a valid `receiptUrl` must be provided;
  - OR an authorized manager override must be present (`overrideManagerId`, `overrideReason`).
  - Otherwise, throws:
    `"Receipt Compliance Violation: Operational expenses exceeding GH₵1,000.00 require a valid receipt attachment or an authorized manager override."`

---

## 4. SERVER-SIDE AUTHORIZED MANAGER OVERRIDE

- **Authorization Role:** Only users with `role === "OWNER"` are permitted to execute an override.
- **Audited Fields:**
  - `overrideManagerId`: Validated against `User` table for active `OWNER` status in the same `businessId`.
  - `overrideReason`: Required non-empty string.
  - `overrideTimestamp`: System clock timestamp recorded at the time of override.
- **Static & Dynamic Protection:**
  - If a worker attempts to pass an override or passes a non-owner ID, execution fails immediately with:
    `"Manager override requires an active authorized manager (Role: OWNER)"`.

---

## 5. FAIL-CLOSED POSTING ELIGIBILITY GATE

- **Cutover Policy:** Operational expenses cannot be posted to the double-entry General Ledger until the ledger cutover date has been officially approved. Historical legacy expenses remain unposted.
- **Fail-Closed Function (`checkPostingCutoverEligibility`):**
  - Queries `Setting` for the business.
  - Verifies `setting.approvedCutoverDate` is present AND `setting.isApproved === true`.
  - If cutover is unapproved or missing, throws:
    `"ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved. Operational expenses cannot be posted to GL before cutover approval."`
- **Historical Expenses:** Existing historical expenses retain `DRAFT` status and are never retroactively posted.

---

## 6. EXPENSE IMMUTABILITY AND COMPENSATING REVERSALS

- **Draft Editing (`updateExpense`):**
  - Only expenses in `DRAFT` status can be edited.
  - Attempting to edit a `POSTED` expense throws:
    `"Financial Integrity Violation: Posted expenses are immutable and cannot be edited. Create an authorized compensating reversal entry instead."`
  - Attempting to edit a `CANCELLED` or `REVERSED` expense is strictly rejected.
- **Draft Cancellation (`cancelExpense`):**
  - Transitions `DRAFT` $\to$ `CANCELLED`.
- **Reversal via Compensating Record (`reverseExpense`):**
  - Never mutates or deletes the original expense's amount, category, or receipt.
  - Reverses the associated GL `JournalTransaction` via `reverseJournalTransaction` from `financial-core.ts`.
  - Generates a new compensating `Expense` record:
    - Status: `REVERSED`
    - Amount: `0` (and `0` pesewas)
    - Description: `[COMPENSATING REVERSAL] ${original.description}`
    - Notes: Reference to original expense ID and audit reason.
  - Marks original expense as `REVERSED`, sets `reversalReason`, `reversedAt`, `reversedById`, and points `compensatingExpenseId` to the newly generated compensating record.
  - **Duplicate Reversal Guard:** Reversing an already reversed expense throws:
    `"Duplicate Reversal Error: This expense has already been reversed"`.

---

## 7. CONCURRENCY & ADVISORY LOCKING

To prevent concurrent double-posting or duplicate reversal races:
- Both `postExpense` and `reverseExpense` acquire a PostgreSQL transactional advisory lock inside the interactive transaction using tagged-template `$queryRaw`:
  ```typescript
  const lockKey = `exp_post:${input.businessId}:${input.id.trim()}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  ```
  ```typescript
  const lockKey = `exp_rev:${input.businessId}:${input.id.trim()}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  ```
- **Fail-Closed Guarantee:**
  - If `tx.$queryRaw` is missing or fails, throws an error immediately; no silent bypass and no `$executeRaw` fallback.

---

## 8. STANDARD CHART OF ACCOUNTS (COA) MAPPING

In `src/lib/services/expenses.ts`, operational expenses map to authoritative COA account codes:

| Operational Category | COA Code | Account Description | Normal Balance |
| :--- | :--- | :--- | :--- |
| `TRANSPORT` | `6110` | Expense: Transport & Customer Delivery | DEBIT |
| `DELIVERY` | `6110` | Expense: Transport & Customer Delivery | DEBIT |
| `PACKAGING` | `6120` | Expense: Packaging & Supplies | DEBIT |
| `MARKETING` | `6130` | Expense: Marketing & Influencers | DEBIT |
| `OPERATIONS` | `6140` | Expense: Store Operations & Utilities | DEBIT |
| `RESTOCKING` | `6140` | Expense: Store Operations & Utilities | DEBIT |
| `OTHER` | `6140` | Expense: Store Operations & Utilities | DEBIT |

Double-entry GL posting debits the respective `61xx` expense account and credits `1110` (Cash Drawer) or `1120` (Mobile Money Wallet).

---

## 9. VERIFICATION & TEST RESULTS

All verifications passed with 100% compliance across all suites:

| Suite | Runner / Command | Tests Executed | Status |
| :--- | :--- | :--- | :--- |
| **Stage 2 Expense Lifecycle** | `node --test tests/phase_2b_4_stage_2_expense_lifecycle.test.mjs` | 13 passed, 0 failed | **PASS** |
| **Stage 1 Core Foundation** | `node --test tests/phase_2b_4_stage_1_core_foundation.test.mjs` | 17 passed, 0 failed | **PASS** |
| **Reversal Concurrency Hardening** | `node --test tests/phase_2b_3_3_concurrency_hardening.test.mjs` | 6 passed, 0 failed | **PASS** |
| **Financial Core & COA** | `node --test tests/phase_2b_financial_core.test.mjs` | 5 passed, 0 failed | **PASS** |
| **Sale Payment & Ledger** | `node --test tests/phase_2b_sale_payment_integration.test.mjs` | 5 passed, 0 failed | **PASS** |
| **Debt Payment Reversal Alignment** | `node --test tests/phase_2b_3_2_reversal_alignment.test.mjs` | 3 passed, 0 failed | **PASS** |
| **Phase 2A Remediation** | `node --test tests/phase_2a_conditional_remediation.test.mjs` | 18 passed, 0 failed | **PASS** |
| **Phase 2A Stabilization** | `node --test tests/phase_2a_stabilization.test.mjs` | 18 passed, 0 failed | **PASS** |
| **Prisma Schema Validation** | `prisma validate` | Valid schema | **PASS** |
| **TypeScript Static Check** | `tsc --noEmit` | Strict compilation (0 errors) | **PASS** |

---

## 10. REPOSITORY INTEGRITY & FILES STAGED

- **Workspace:** Isolated workspace `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`
- **Primary Workspace:** `D:\Projects\Avencia Project` verified clean & untouched.
- **Files Modified / Created for Stage 2:**
  1. `prisma/schema.prisma`
  2. `prisma/migrations/20261127210000_expense_ledger_lifecycle/migration.sql`
  3. `src/lib/services/expenses.ts`
  4. `src/lib/actions/expense-actions.ts`
  5. `src/app/api/expenses/route.ts`
  6. `tests/phase_2b_4_stage_2_expense_lifecycle.test.mjs`
  7. `PHASE_2B_4_STAGE_2_COMPLETION_REPORT.md`

---

## 11. NEXT STEPS (STAGE 3 BOUNDARY)

Stage 2 implementation is complete. Per the strict safety boundaries:
- Work terminates here.
- Stage 3 (Supplier Invoices, AP & Supplier Credits) has NOT been started.
- All changes are prepared for local commit on `phase-2b-3-4-advisory-lock-fail-closed` without push, merge, or deployment.
