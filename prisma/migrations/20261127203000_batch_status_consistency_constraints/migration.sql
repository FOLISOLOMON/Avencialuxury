-- Phase 2B.4 Stage 1 Final Acceptance: Batch Status Consistency Constraints
-- Enforce database-level invariants between salesHistoryStatus, hasCommencedSales, and firstSaleAt:
-- 1. COMMENCED requires hasCommencedSales = true and firstSaleAt IS NOT NULL.
-- 2. VERIFIED_UNSOLD requires hasCommencedSales = false and firstSaleAt IS NULL.
-- 3. UNVERIFIED_LEGACY requires (IF hasCommencedSales THEN firstSaleAt IS NOT NULL ELSE firstSaleAt IS NULL).

ALTER TABLE "Batch"
ADD CONSTRAINT "chk_batch_sales_history_status_consistency"
CHECK (
  (
    "salesHistoryStatus" = 'COMMENCED'
    AND "hasCommencedSales" = true
    AND "firstSaleAt" IS NOT NULL
  )
  OR
  (
    "salesHistoryStatus" = 'VERIFIED_UNSOLD'
    AND "hasCommencedSales" = false
    AND "firstSaleAt" IS NULL
  )
  OR
  (
    "salesHistoryStatus" = 'UNVERIFIED_LEGACY'
    AND (
      ("hasCommencedSales" = true AND "firstSaleAt" IS NOT NULL)
      OR
      ("hasCommencedSales" = false AND "firstSaleAt" IS NULL)
    )
  )
);
