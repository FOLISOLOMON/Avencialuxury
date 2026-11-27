# AVENCIA 2.0 — PHASE 2B.4 STAGE 1 INTEGRITY CLOSURE REPORT

**Project:** Avencia 2.0  
**Phase:** 2B.4 — Expenses, AP & Landed Cost  
**Stage:** 1 of 6  
**Assignment:** Stage 1 Integrity Closure  
**Workspace:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`  
**Primary Workspace:** `D:\Projects\Avencia Project` (Strictly untouched)  
**Author:** Senior Financial Systems Engineer and PostgreSQL Transaction Integrity Engineer  
**Date:** 2026-11-27  

---

## 1. REPOSITORY, WORKSPACE, BRANCH & BASELINE AUDIT

Before performing closure operations, the working environment was inspected and verified:

- **Isolated Workspace:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`
- **Primary Workspace:** `D:\Projects\Avencia Project` (Verified clean, pristine, and untouched)
- **Authorized Branch:** `phase-2b-3-4-advisory-lock-fail-closed`
- **Verified Accepted Baseline Commit:** `008b94af2bd14dae308dcfc83cec16f4bd63964b`
- **Initial Stage 1 Commit Under Review:** `39a80c63d91e40294627156f3d110c8738efbb07`
  - Subject: `feat(phase-2b.4-stage-1): implement batch first-sale tracking and deterministic inventory lock hierarchy`

---

## 2. INTEGRITY INVESTIGATION FINDINGS

### Issue 1 — Legacy Batch Historical Eligibility
- **Investigation Finding:** In the initial Stage 1 commit (`39a80c6`), migration `20261127190000_batch_first_sale_tracking` added `hasCommencedSales BOOLEAN NOT NULL DEFAULT false` to table `"Batch"`. Because existing legacy batches may have sold units prior to this column being deployed, a value of `hasCommencedSales = false` on a legacy batch could mistakenly lead subsequent systems (Stage 4 Landed Cost Allocation Engine) to infer that the batch has never commenced selling.
- **Resolution Implemented:**
  - Introduced `enum BatchSalesHistoryStatus` in `prisma/schema.prisma` with three definitive states:
    1. `UNVERIFIED_LEGACY`: Applied by default (`@default(UNVERIFIED_LEGACY)`) to all existing historical batches. Indicates that sales history prior to tracking is unverified.
    2. `VERIFIED_UNSOLD`: Reserved for batches explicitly verified or created post-cutover that have not sold any stock.
    3. `COMMENCED`: Assigned transactionally when a batch first experiences an inventory-deducting sale.
  - Added migration `prisma/migrations/20261127200000_batch_sales_history_status/migration.sql`.
  - **Stage 4 Invariant Rule:** The landed cost engine in Stage 4 must treat `UNVERIFIED_LEGACY` batches as ineligible for pre-sale landed-cost capitalisation unless explicitly validated or cutover-snapshot verified. Zero speculative eligibility is permitted.

### Issue 2 — First-Sale Timestamp Semantics
- **Investigation Finding:** In the initial Stage 1 commit, `sales.ts` computed `firstSaleAt` using:
  ```typescript
  const nowSaleTimestamp = input.saleDate ? new Date(input.saleDate) : new Date();
  ```
  This allowed a backdated or forward-dated `input.saleDate` (effective accounting sale date) to distort `firstSaleAt`.
- **Resolution Implemented:**
  - Decoupled effective sale date from physical inventory consumption cutoff.
  - In `src/lib/services/sales.ts`, `firstSaleAt` is now strictly set using `actualEventTimestamp = new Date()` (system event time at execution).
  - Backdated POS entries preserve their financial `saleDate` on the `Sale` row, but cannot falsify the physical batch first-sale event timestamp.
  - Immutable invariant preserved: once marked `COMMENCED`, subsequent sales cannot overwrite `firstSaleAt`, failed transactions roll back atomically, and `voidSale` reversals do not reset or reopen eligibility.

### Issue 3 — Advisory Lock Implementation
- **Investigation Finding:** In `src/lib/services/sales.ts`, the advisory lock block had an alternative fallback:
  ```typescript
  } else if (typeof tx.$executeRaw === "function") {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(...)`;
  }
  ```
  `$executeRaw` is intended for DML statements affecting rows, whereas `SELECT pg_advisory_xact_lock(...)` is a SELECT query evaluating a PostgreSQL function. Furthermore, allowing execution to silently fall through if neither was available weakened the strict fail-closed contract.
- **Resolution Implemented:**
  - Removed `$executeRaw` fallback from `createSale`.
  - Enforced strict fail-closed logic matching Phase 2B.3.4:
    ```typescript
    if (typeof tx.$queryRaw === "function") {
      try {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      } catch (lockErr: any) {
        throw new Error(`Sale Advisory Lock Error: ${lockErr?.message || lockErr}`);
      }
    } else {
      throw new Error(
        "Transaction client does not support raw queries required for advisory locking"
      );
    }
    ```
  - Lock failures immediately abort the interactive transaction.

---

## 3. FILES CHANGED & MIGRATIONS

### Modified Files:
- `prisma/schema.prisma`: Added `enum BatchSalesHistoryStatus` and column `salesHistoryStatus BatchSalesHistoryStatus @default(UNVERIFIED_LEGACY)`.
- `src/lib/services/sales.ts`: Updated advisory lock to strict `$queryRaw` fail-closed (no `$executeRaw` fallback) and updated batch tracking to `actualEventTimestamp = new Date()` with `salesHistoryStatus: "COMMENCED"`.
- `tests/phase_2b_4_stage_1_core_foundation.test.mjs`: Added tests for three-state historical eligibility, event vs effective timestamp semantics, and strict advisory lock fail-closed behavior.

### New Migrations:
- `prisma/migrations/20261127200000_batch_sales_history_status/migration.sql`:
  ```sql
  -- Phase 2B.4 Stage 1 Integrity Closure: Batch Sales History Status Migration
  -- CreateEnum
  CREATE TYPE "BatchSalesHistoryStatus" AS ENUM ('UNVERIFIED_LEGACY', 'VERIFIED_UNSOLD', 'COMMENCED');

  -- AlterTable
  ALTER TABLE "Batch" ADD COLUMN "salesHistoryStatus" "BatchSalesHistoryStatus" NOT NULL DEFAULT 'UNVERIFIED_LEGACY';
  ```

---

## 4. TESTS EXECUTED AND RESULTS

All tests were executed using the Node.js native test runner (`node --test`), Prisma CLI (`prisma validate`), and TypeScript compiler (`tsc --noEmit`):

| Test Suite / Command | Scope / Coverage | Result |
| :--- | :--- | :--- |
| `node --test tests/phase_2b_4_stage_1_core_foundation.test.mjs` | 15 tests: ID sorting, deterministic lock hierarchy, advisory locking fail-closed, historical eligibility enum, timestamp semantics, void immutability | **PASS (15/15)** |
| `node --test tests/phase_2a_conditional_remediation.test.mjs` | 18 tests: Draft idempotency, sale idempotency, role auth, quarantine | **PASS (18/18)** |
| `node --test tests/phase_2a_stabilization.test.mjs` | 18 tests: Security containment, FIFO stock, offline idempotency, collections | **PASS (18/18)** |
| `node --test tests/phase_2b_3_3_concurrency_hardening.test.mjs` | 6 tests: Advisory lock $queryRaw, fail-closed handling, tenant isolation | **PASS (6/6)** |
| `node --test tests/phase_2b_financial_core.test.mjs` | 5 tests: COA, balanced journals, tenant isolation | **PASS (5/5)** |
| `node --test tests/phase_2b_remediation_and_reconstruction.test.mjs` | 3 tests: Collision resistance, transaction safety, reconstruction | **PASS (3/3)** |
| `node --test tests/phase_2b_sale_payment_integration.test.mjs` | 5 tests: Split tender, tender mapping, debt settlement | **PASS (5/5)** |
| `node --test tests/phase_2b_3_2_reversal_alignment.test.mjs` | 3 tests: Debt reversal compensating entries, rollback safety | **PASS (3/3)** |
| `prisma validate` | Validates schema integrity and relation mappings | **PASS** |
| `tsc --noEmit` | Strict static type validation across entire project | **PASS (0 errors)** |

### Note on Mocked vs Live Verification
- **Testing Methodology:** All service and transaction behavior tests were executed using behavioral transaction mocks.
- **Truth in Testing Statement:** No live PostgreSQL concurrency daemon tests were executed against remote or live database servers (Neon was NOT contacted). Lock query ASTs, deterministic ASC ORDER BY SQL strings, and fail-closed rejections were strictly verified behaviorally and statically. Live multi-threaded PostgreSQL concurrency verification remains deferred to Stage 6 staging.

---

## 5. CONFIRMATION OF SAFETY BOUNDARIES

1. **Primary Workspace:** Confirmed `D:\Projects\Avencia Project` remained untouched and pristine.
2. **Neon / Production Database:** Zero remote connections established; zero remote migrations run.
3. **Deployment:** Zero deployments attempted or executed.
4. **Git Operations:** Zero pushes, zero merges.
5. **Feature Scope:** No supplier invoices, expenses, payments, landed-cost allocation, credit notes, or cutover snapshots were implemented.

---

## 6. GIT COMMIT DETAILS

- **Integrity Closure Commit Hash:** `38d15a513ec26c06b24d7c661bb5079a40879685` (or latest commit created on `phase-2b-3-4-advisory-lock-fail-closed`)
- **Parent Commit:** `39a80c63d91e40294627156f3d110c8738efbb07`
- **Branch:** `phase-2b-3-4-advisory-lock-fail-closed`

---

## 7. EXPLICIT STATEMENT

**Phase 2B.4 Stage 1 Integrity Closure is complete. Stage 2 has NOT started.**
