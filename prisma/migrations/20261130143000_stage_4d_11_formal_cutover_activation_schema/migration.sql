-- Stage 4D.11: Formal Cutover Activation Schema & Gate Integrity
-- Strictly additive migration. Preserves existing Setting rows with cutoverActivatedAt = NULL.
-- Zero default activation timestamp, zero backfill, zero automatic cutover activation.

ALTER TABLE "Setting"
  ADD COLUMN IF NOT EXISTS "cutoverActivatedAt" TIMESTAMP(3);
