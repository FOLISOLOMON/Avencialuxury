-- Additive migration: add optional beauty attributes (shade, finish) to Product
ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "shade" TEXT,
  ADD COLUMN IF NOT EXISTS "finish" TEXT;
