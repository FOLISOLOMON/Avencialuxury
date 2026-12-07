-- Stage 4D.2: Persist exact FIFO consumed cost in integer pesewas on SaleItem
-- Strictly additive migration. Preserves nullable legacy SaleItem rows with zero backfill.

ALTER TABLE "SaleItem"
  ADD COLUMN IF NOT EXISTS "costPesewas" BIGINT;

ALTER TABLE "SaleItem"
  DROP CONSTRAINT IF EXISTS "chk_sale_item_cost_pesewas_nonneg";

ALTER TABLE "SaleItem"
  ADD CONSTRAINT "chk_sale_item_cost_pesewas_nonneg"
  CHECK ("costPesewas" IS NULL OR "costPesewas" >= 0);
