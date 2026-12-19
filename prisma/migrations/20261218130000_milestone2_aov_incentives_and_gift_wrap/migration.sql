-- Milestone 2: CEO-Controlled Free-Delivery Progress Incentive & Luxury Gift Wrapping
-- Strictly additive, non-destructive migration. No hardcoded defaults for prices or thresholds.

ALTER TABLE "Setting"
  ADD COLUMN IF NOT EXISTS "freeDeliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "freeDeliveryMinAmount" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "freeDeliveryCurrency" TEXT,
  ADD COLUMN IF NOT EXISTS "freeDeliveryEligibleZones" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "giftWrapEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "giftWrapPrice" DECIMAL(12, 2);

ALTER TABLE "OnlineOrder"
  ADD COLUMN IF NOT EXISTS "giftWrapRequested" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "giftWrapFee" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "giftMessage" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryZone" TEXT,
  ADD COLUMN IF NOT EXISTS "freeDeliveryQualified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "freeDeliveryThresholdApplied" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "orderTotal" DECIMAL(12, 2);

ALTER TABLE "Sale"
  ADD COLUMN IF NOT EXISTS "giftWrapFee" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "giftMessage" TEXT,
  ADD COLUMN IF NOT EXISTS "freeDeliveryQualified" BOOLEAN NOT NULL DEFAULT false;
