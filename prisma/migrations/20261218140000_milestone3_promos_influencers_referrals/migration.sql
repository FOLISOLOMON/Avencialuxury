-- Milestone 3: Promotional Codes, Influencer Attribution & Avencia Scent Circle Referrals
-- Strictly additive, non-destructive migration. No hardcoded business pricing or limits.

-- 1. Extend CustomerCreditEntryType
ALTER TYPE "CustomerCreditEntryType" ADD VALUE IF NOT EXISTS 'REFERRAL_REWARD';
ALTER TYPE "CustomerCreditEntryType" ADD VALUE IF NOT EXISTS 'REFERRAL_REVERSAL';

-- 2. New Milestone 3 Enums (idempotent creation)
DO $$ BEGIN
  CREATE TYPE "PromoDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "PromoCodeSourceType" AS ENUM ('GENERAL', 'INFLUENCER');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "PromoRedemptionStatus" AS ENUM ('RESERVED', 'COMPLETED', 'CANCELLED', 'REFUNDED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralRewardType" AS ENUM ('FIXED_CREDIT', 'PERCENTAGE_CREDIT');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralEligibilityRule" AS ENUM ('FIRST_PAID_ORDER', 'ANY_PAID_ORDER');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReferralAttributionStatus" AS ENUM ('PENDING', 'REWARDED', 'CANCELLED', 'REVERSED');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 3. PromoCode table
CREATE TABLE IF NOT EXISTS "PromoCode" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "sourceType" "PromoCodeSourceType" NOT NULL DEFAULT 'GENERAL',
  "influencerName" TEXT,
  "influencerHandle" TEXT,
  "discountType" "PromoDiscountType" NOT NULL,
  "discountValue" DECIMAL(12, 2) NOT NULL,
  "minOrderAmount" DECIMAL(12, 2),
  "maxDiscountAmount" DECIMAL(12, 2),
  "startsAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "isUnlimitedUses" BOOLEAN NOT NULL DEFAULT false,
  "maxUses" INTEGER,
  "perCustomerLimit" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "applicableProductIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "applicableCategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "applicationCount" INTEGER NOT NULL DEFAULT 0,
  "currentReservations" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PromoCode_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PromoCode_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PromoCode_businessId_code_key" ON "PromoCode"("businessId", "code");
CREATE INDEX IF NOT EXISTS "PromoCode_businessId_isActive_sourceType_idx" ON "PromoCode"("businessId", "isActive", "sourceType");

-- 4. ReferralProgramSetting table
CREATE TABLE IF NOT EXISTS "ReferralProgramSetting" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "rewardType" "ReferralRewardType",
  "referrerRewardAmount" DECIMAL(12, 2),
  "friendDiscountType" "ReferralDiscountType",
  "friendDiscountAmount" DECIMAL(12, 2),
  "eligibilityRule" "ReferralEligibilityRule" NOT NULL DEFAULT 'FIRST_PAID_ORDER',
  "isUnlimitedUsesPerCode" BOOLEAN NOT NULL DEFAULT false,
  "maxUsesPerCode" INTEGER,
  "minOrderAmount" DECIMAL(12, 2),
  "rewardExpiryDays" INTEGER,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralProgramSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralProgramSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralProgramSetting_businessId_key" ON "ReferralProgramSetting"("businessId");

-- 5. ReferralCode table
CREATE TABLE IF NOT EXISTS "ReferralCode" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "accountId" TEXT,
  "customerId" TEXT,
  "code" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "successfulUses" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralCode_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralCode_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralCode_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StorefrontCustomerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralCode_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_accountId_key" ON "ReferralCode"("accountId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_customerId_key" ON "ReferralCode"("customerId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_businessId_code_key" ON "ReferralCode"("businessId", "code");
CREATE INDEX IF NOT EXISTS "ReferralCode_businessId_isActive_idx" ON "ReferralCode"("businessId", "isActive");

-- 6. Extend OnlineOrder table
ALTER TABLE "OnlineOrder"
  ADD COLUMN IF NOT EXISTS "promoCodeId" TEXT,
  ADD COLUMN IF NOT EXISTS "promoCodeApplied" TEXT,
  ADD COLUMN IF NOT EXISTS "promoDiscountAmount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "referralCodeApplied" TEXT,
  ADD COLUMN IF NOT EXISTS "referralDiscountAmount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(12, 2) NOT NULL DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE "OnlineOrder"
    ADD CONSTRAINT "OnlineOrder_promoCodeId_fkey"
    FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 7. PromoRedemption table
CREATE TABLE IF NOT EXISTS "PromoRedemption" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "promoCodeId" TEXT NOT NULL,
  "onlineOrderId" TEXT NOT NULL,
  "saleId" TEXT,
  "customerId" TEXT,
  "accountId" TEXT,
  "customerPhone" TEXT,
  "normalizedPhone" TEXT,
  "status" "PromoRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
  "discountAmount" DECIMAL(12, 2) NOT NULL,
  "orderSubtotal" DECIMAL(12, 2) NOT NULL,
  "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "refundedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PromoRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PromoRedemption_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PromoRedemption_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PromoRedemption_onlineOrderId_fkey" FOREIGN KEY ("onlineOrderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PromoRedemption_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PromoRedemption_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PromoRedemption_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StorefrontCustomerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PromoRedemption_onlineOrderId_key" ON "PromoRedemption"("onlineOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoRedemption_saleId_key" ON "PromoRedemption"("saleId");
CREATE INDEX IF NOT EXISTS "PromoRedemption_businessId_promoCodeId_status_idx" ON "PromoRedemption"("businessId", "promoCodeId", "status");
CREATE INDEX IF NOT EXISTS "PromoRedemption_businessId_promoCodeId_normalizedPhone_idx" ON "PromoRedemption"("businessId", "promoCodeId", "normalizedPhone");

-- 8. ReferralAttribution table
CREATE TABLE IF NOT EXISTS "ReferralAttribution" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "referralCodeId" TEXT NOT NULL,
  "referrerAccountId" TEXT,
  "referrerCustomerId" TEXT,
  "referredCustomerId" TEXT,
  "referredAccountId" TEXT,
  "referredPhone" TEXT NOT NULL,
  "referredNormalizedPhone" TEXT NOT NULL,
  "onlineOrderId" TEXT NOT NULL,
  "saleId" TEXT,
  "status" "ReferralAttributionStatus" NOT NULL DEFAULT 'PENDING',
  "welcomeDiscountAmount" DECIMAL(12, 2) NOT NULL,
  "rewardAmount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "rewardIssuedAt" TIMESTAMP(3),
  "reversedAt" TIMESTAMP(3),
  "reversalReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReferralAttribution_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferralAttribution_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralAttribution_referralCodeId_fkey" FOREIGN KEY ("referralCodeId") REFERENCES "ReferralCode"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralAttribution_referredCustomerId_fkey" FOREIGN KEY ("referredCustomerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "ReferralAttribution_referredAccountId_fkey" FOREIGN KEY ("referredAccountId") REFERENCES "StorefrontCustomerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "ReferralAttribution_onlineOrderId_fkey" FOREIGN KEY ("onlineOrderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReferralAttribution_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralAttribution_onlineOrderId_key" ON "ReferralAttribution"("onlineOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReferralAttribution_saleId_key" ON "ReferralAttribution"("saleId");
CREATE INDEX IF NOT EXISTS "ReferralAttribution_businessId_referralCodeId_status_idx" ON "ReferralAttribution"("businessId", "referralCodeId", "status");
CREATE INDEX IF NOT EXISTS "ReferralAttribution_businessId_referredNormalizedPhone_idx" ON "ReferralAttribution"("businessId", "referredNormalizedPhone");
CREATE INDEX IF NOT EXISTS "ReferralAttribution_businessId_referrerCustomerId_status_idx" ON "ReferralAttribution"("businessId", "referrerCustomerId", "status");

-- 9. Extend CustomerCreditEntry with referralAttributionId + DB idempotency partial unique index
ALTER TABLE "CustomerCreditEntry"
  ADD COLUMN IF NOT EXISTS "referralAttributionId" TEXT;

DO $$ BEGIN
  ALTER TABLE "CustomerCreditEntry"
    ADD CONSTRAINT "CustomerCreditEntry_referralAttributionId_fkey"
    FOREIGN KEY ("referralAttributionId") REFERENCES "ReferralAttribution"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE INDEX IF NOT EXISTS "CustomerCreditEntry_referralAttributionId_idx" ON "CustomerCreditEntry"("referralAttributionId");
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerCreditEntry_referralAttribution_type_unique"
  ON "CustomerCreditEntry"("referralAttributionId", "type")
  WHERE "referralAttributionId" IS NOT NULL;
