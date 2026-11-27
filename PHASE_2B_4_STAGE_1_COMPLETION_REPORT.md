# AVENCIA 2.0 — PHASE 2B.4 STAGE 1 COMPLETION REPORT
## CORE FOUNDATION & CONCURRENCY HIERARCHY

**Project:** Avencia 2.0  
**Phase:** 2B.4 — Expenses, AP & Landed Cost  
**Stage:** 1 of 6  
**Stage Title:** Core Foundation & Concurrency Hierarchy  
**Workspace:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`  
**Primary Workspace:** `D:\Projects\Avencia Project` (Strictly untouched)  
**Author:** Senior TypeScript/Next.js Engineer, PostgreSQL Transaction Architect and Financial Systems Engineer  
**Date:** 2026-11-27  

---

## 1. VERIFIED BASELINE & ENVIRONMENT VERIFICATION

Prior to implementation, the working environment was inspected to satisfy all safety constraints:

- **Accepted Baseline Commit:** `008b94af2bd14dae308dcfc83cec16f4bd63964b`
- **Active Branch:** `phase-2b-3-4-advisory-lock-fail-closed`
- **Working Directory:** `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration`
- **Verified Commit HEAD:** `008b94af2bd14dae308dcfc83cec16f4bd63964b`
- **Primary Workspace Verification:** Confirmed `D:\Projects\Avencia Project` remained strictly untouched.

---

## 2. FINAL STAGE 1 COMMIT

- **Branch:** `phase-2b-3-4-advisory-lock-fail-closed`
- **Commit Message:** `feat(phase-2b.4-stage-1): implement batch first-sale tracking and deterministic inventory lock hierarchy`
- **Status:** Dedicated Stage 1 commit created; not pushed or merged.

---

## 3. CHANGED & CREATED FILES

The scope of changes was strictly restricted to Stage 1 deliverables:

| File Path | Action | Description |
| :--- | :--- | :--- |
| `prisma/schema.prisma` | Modified | Added `hasCommencedSales Boolean @default(false)` and `firstSaleAt DateTime?` to `Batch` model. |
| `prisma/migrations/20261127190000_batch_first_sale_tracking/migration.sql` | Created | SQL migration adding `hasCommencedSales` and `firstSaleAt` with safe defaults. |
| `src/lib/inventory/locking.ts` | Created | Reusable deterministic ID sorting (`sortDeterministicIds`), two-phase row locking (`acquireInventoryLocks`: `Product ASC FOR UPDATE` -> `Batch ASC FOR UPDATE`), and fail-closed advisory locking (`acquireFailClosedAdvisoryLock`). |
| `src/lib/services/sales.ts` | Modified | Integrated deterministic two-phase inventory locks (`Product ASC` -> `Batch ASC`) and transactional `hasCommencedSales` / `firstSaleAt` tracking on first stock deduction. Upgraded advisory lock to fail-closed tagged template `$queryRaw`. |
| `tests/phase_2b_4_stage_1_core_foundation.test.mjs` | Created | Automated unit and integration test suite verifying ID sorting, deterministic lock queries, fail-closed handling, batch first-sale tracking, and reversal immutability. |
| `PHASE_2B_4_STAGE_1_COMPLETION_REPORT.md` | Created | Authoritative stage completion report. |

---

## 4. MIGRATION DETAILS

- **Migration Folder:** `prisma/migrations/20261127190000_batch_first_sale_tracking/`
- **SQL Migration:** `migration.sql`
- **DDL Changes:**
  ```sql
  -- Phase 2B.4 Stage 1: Batch First-Sale Tracking & Concurrency Hierarchy
  -- AlterTable Batch to add hasCommencedSales and firstSaleAt

  ALTER TABLE "Batch" ADD COLUMN "hasCommencedSales" BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE "Batch" ADD COLUMN "firstSaleAt" TIMESTAMP(3);
  ```
- **Integrity Guarantee:** Defaults (`DEFAULT false` and `NULL`) preserve existing batch behavior. Existing historical inventory quantities and timestamps were not altered or fabricated.

---

## 5. LOCKING IMPLEMENTATION DETAILS

### 5.1 Reusable Locking Utility (`src/lib/inventory/locking.ts`)
- **Deterministic ID Sorting:** `sortDeterministicIds` filters, trims, deduplicates, and sorts product and batch IDs in strict alphanumeric ascending order (`a < b ? -1 : a > b ? 1 : 0`).
- **Deterministic Lock Ordering:** `acquireInventoryLocks` enforces:
  $$\text{Product Row Locks } (\text{productId ASC}) \longrightarrow \text{Batch Row Locks } (\text{batchId ASC})$$
  1. `SELECT "id" FROM "Product" WHERE "id" IN (...) ORDER BY "id" ASC FOR UPDATE`
  2. `SELECT "id", "hasCommencedSales" FROM "Batch" WHERE "id" IN (...) ORDER BY "id" ASC FOR UPDATE`
- **Fail-Closed Locking:** Throws `ERR_LOCK_CLIENT_UNSUPPORTED` if the transaction client lacks `$queryRaw`, and throws `ERR_PRODUCT_LOCK_FAILED` or `ERR_BATCH_LOCK_FAILED` on query failure. No silent fallback to an unlocked transaction.
- **Fail-Closed Advisory Lock Utility:** `acquireFailClosedAdvisoryLock` executes `SELECT pg_advisory_xact_lock(hashtext(${lockKey}))` via `$queryRaw` and fails closed if rejected or if raw query capability is missing.

### 5.2 Sales Service Integration (`src/lib/services/sales.ts`)
- Inside `createSale`'s interactive transaction:
  1. If `idempMarker` exists, advisory locking is executed via fail-closed `$queryRaw` (or `$executeRaw` fallback on raw client).
  2. Candidate product IDs are extracted from `input.items` and sorted deterministically ascending.
  3. Product row locks are acquired via `acquireInventoryLocks(tx, { productIds: candidateProductIds })`.
  4. Active candidate batches are discovered and their IDs sorted ascending, followed by `acquireInventoryLocks(tx, { batchIds: candidateBatchIds })`.
  5. FIFO stock allocation and atomic stock deductions proceed within the secured transaction boundary.

---

## 6. BATCH FIRST-SALE TRACKING IMPLEMENTATION

- In `src/lib/services/sales.ts`:
  ```typescript
  const uniqueBatchIds: string[] = Array.from(new Set(batchDeductions.map((b) => b.batchId)));
  const nowSaleTimestamp = input.saleDate ? new Date(input.saleDate) : new Date();
  for (const bId of uniqueBatchIds) {
    await tx.batch.updateMany({
      where: {
        id: bId,
        hasCommencedSales: false,
      },
      data: {
        hasCommencedSales: true,
        firstSaleAt: nowSaleTimestamp,
      },
    });
  }
  ```
- **Idempotency & Non-Overwriting:** The `where: { id: bId, hasCommencedSales: false }` predicate guarantees that once a batch has commenced sales, subsequent sales will not overwrite `firstSaleAt`.
- **Failure Safety:** If the sale transaction fails or rolls back, all batch tracking updates roll back atomically.
- **Reversal Preservation:** In `voidSale` (`src/lib/services/sales.ts`), inventory stock is restored to `BatchItem.quantityRemaining` and batch status is synchronized, but `hasCommencedSales` and `firstSaleAt` are preserved untouched. Reversing a sale does not reopen landed-cost eligibility.

---

## 7. TESTS EXECUTED AND RESULTS

All tests were executed using Node.js native test runner (`node --test`), Prisma CLI (`prisma validate`), and TypeScript compiler (`tsc --noEmit`):

| Test Suite / Tool | Command | Tests / Result | Status |
| :--- | :--- | :--- | :--- |
| **Stage 1 Core Foundation Suite** | `node --test tests/phase_2b_4_stage_1_core_foundation.test.mjs` | 12 tests (ID sort, deterministic lock ordering, fail-closed locks, sales lock integration, first-sale tracking, void preservation) | **PASS (12/12)** |
| **Phase 2A Conditional Remediation Suite** | `node --test tests/phase_2a_conditional_remediation.test.mjs` | 18 tests (idempotency, auth, POS pricing, quarantine) | **PASS (18/18)** |
| **Phase 2A Stabilization Suite** | `node --test tests/phase_2a_stabilization.test.mjs` | 18 tests (security, FIFO inventory, offline POS, voiding) | **PASS (18/18)** |
| **Phase 2B.3.4 Concurrency Hardening Suite** | `node --test tests/phase_2b_3_3_concurrency_hardening.test.mjs` | 6 tests (advisory locks, fail-closed queryRaw, tenant keys) | **PASS (6/6)** |
| **Phase 2B.1 Financial Core Suite** | `node --test tests/phase_2b_financial_core.test.mjs` | 5 tests (chart of accounts, balanced journal workflow) | **PASS (5/5)** |
| **Phase 2B.2 Reconstruction Suite** | `node --test tests/phase_2b_remediation_and_reconstruction.test.mjs` | 3 tests (collision safety, advisory lock safety) | **PASS (3/3)** |
| **Phase 2B.3 Sale Payment Integration Suite** | `node --test tests/phase_2b_sale_payment_integration.test.mjs` | 5 tests (tender mapping, split tender, overpayment guard) | **PASS (5/5)** |
| **Phase 2B.3.2 Reversal Alignment Suite** | `node --test tests/phase_2b_3_2_reversal_alignment.test.mjs` | 3 tests (debt reversal compensating journal) | **PASS (3/3)** |
| **Prisma Schema Validation** | `prisma validate` | Validates schema integrity and relation mappings | **PASS** |
| **TypeScript Type Check** | `tsc --noEmit` | Strict static type check across the workspace | **PASS (0 errors)** |

---

## 8. TESTS NOT EXECUTED AND REASONS

- **Live PostgreSQL daemon concurrency stress tests with physical threads/connections:** Not executed against remote or live database because production/Neon access is strictly prohibited in this phase and no local disposable PostgreSQL instance was provided in the environment. All behavioral invariants, SQL AST/template generation, lock ordering, and fail-closed rejections were validated via transaction mocks and static verification.
- **Remote database migrations:** Not executed against remote databases; isolation rules strictly observed.

---

## 9. SAFETY AND ISOLATION CONFIRMATION

1. **Primary Workspace:** Confirmed `D:\Projects\Avencia Project` remained untouched.
2. **Neon / Production Database:** Zero remote connections established; zero migrations run on remote databases.
3. **Deployment:** Zero deployments attempted or executed.
4. **Scope Control:** Supplier invoice models, expense lifecycle models, landed-cost allocation models, and cutover snapshots were **not** introduced in Stage 1. Dual COGS (`5110`/`5120`) was **not** implemented in this stage.

---

## 10. KNOWN LIMITATIONS AND RISKS

1. **Batch vs BatchItem Granularity:** The schema currently attaches `hasCommencedSales` and `firstSaleAt` to `Batch`. Because multiple products can exist within one batch (via `BatchItem`), commencing sales for one product marks the entire batch as having commenced sales. This aligns with batch-level landed-cost allocation rules (landed costs apply to the entire batch/shipment before any sale occurs), but Stage 4 must account for this when allocating multi-item freight invoices.
2. **Mocked Concurrency:** While deterministic locking queries (`ORDER BY id ASC FOR UPDATE`) are structurally guaranteed, live multi-client PostgreSQL thread contention tests remain to be verified in Stage 6 staging environment.

---

## 11. EXPLICIT STATEMENT

**Stage 1 is complete. Stage 2 has NOT started.**
