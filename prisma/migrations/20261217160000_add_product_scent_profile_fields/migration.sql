-- Additive migration for Avencia storefront product scent profile fields
ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "gender" TEXT,
  ADD COLUMN IF NOT EXISTS "longevity" TEXT,
  ADD COLUMN IF NOT EXISTS "sillage" TEXT;
