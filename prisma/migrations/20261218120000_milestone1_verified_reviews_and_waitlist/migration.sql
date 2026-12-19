-- Milestone 1: Verified Buyer Reviews & Public Notify-Me Waitlist Metadata
-- Additive, non-destructive migration preserving all existing data and constraints.

-- 1. Extend FeedbackSource enum safely
ALTER TYPE "FeedbackSource" ADD VALUE IF NOT EXISTS 'STOREFRONT_VERIFIED';

-- 2. Create Verified Review enums
CREATE TYPE "VerifiedReviewStatus" AS ENUM (
  'NOT_REQUESTED',
  'REQUESTED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED'
);

CREATE TYPE "ReviewLongevity" AS ENUM (
  'UNDER_4_HOURS',
  'HOURS_4_TO_6',
  'HOURS_6_TO_8',
  'HOURS_8_TO_12',
  'OVER_12_HOURS'
);

CREATE TYPE "ReviewProjection" AS ENUM (
  'SOFT',
  'MODERATE',
  'STRONG'
);

-- 3. Extend CustomerFeedback for verified purchase reviews, delivery confirmation, tokens, and moderation
ALTER TABLE "CustomerFeedback"
  ALTER COLUMN "comments" SET DEFAULT '',
  ADD COLUMN IF NOT EXISTS "saleItemId" TEXT,
  ADD COLUMN IF NOT EXISTS "isVerifiedPurchase" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "reviewStatus" "VerifiedReviewStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  ADD COLUMN IF NOT EXISTS "longevity" "ReviewLongevity",
  ADD COLUMN IF NOT EXISTS "projection" "ReviewProjection",
  ADD COLUMN IF NOT EXISTS "reviewerDisplayName" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewTokenHash" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewTokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewTokenRevokedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveryConfirmedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveryConfirmedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewRequestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewRequestedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewSubmittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewModeratedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewModeratedById" TEXT,
  ADD COLUMN IF NOT EXISTS "moderationReason" TEXT;

ALTER TABLE "CustomerFeedback"
  ADD CONSTRAINT "CustomerFeedback_saleItemId_fkey"
  FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerFeedback_reviewTokenHash_key"
  ON "CustomerFeedback"("reviewTokenHash");

-- Enforce at most one verified review record per (businessId, saleItemId)
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerFeedback_businessId_saleItemId_active_key"
  ON "CustomerFeedback"("businessId", "saleItemId")
  WHERE "saleItemId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "CustomerFeedback_businessId_productId_reviewStatus_idx"
  ON "CustomerFeedback"("businessId", "productId", "reviewStatus");

CREATE INDEX IF NOT EXISTS "CustomerFeedback_businessId_reviewStatus_reviewSubmittedAt_idx"
  ON "CustomerFeedback"("businessId", "reviewStatus", "reviewSubmittedAt");

CREATE INDEX IF NOT EXISTS "CustomerFeedback_saleItemId_idx"
  ON "CustomerFeedback"("saleItemId");

-- 4. Extend CustomerInterestedProduct for conflict-safe public storefront waitlist metadata
ALTER TABLE "CustomerInterestedProduct"
  ADD COLUMN IF NOT EXISTS "requestedName" TEXT,
  ADD COLUMN IF NOT EXISTS "requestedPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "normalizedPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "identityConflictNote" TEXT;

CREATE INDEX IF NOT EXISTS "CustomerInterestedProduct_businessId_productId_normalizedPhone_status_idx"
  ON "CustomerInterestedProduct"("businessId", "productId", "normalizedPhone", "status");
