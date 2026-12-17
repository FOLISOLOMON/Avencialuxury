-- Additive migration for Avencia Marketing Studio
-- Safe to apply forward-only; does not modify or drop any existing business, inventory, or financial tables.

-- CreateEnum
CREATE TYPE "MarketingCampaignType" AS ENUM (
  'SEASONAL_PROMOTION',
  'DISCOUNT_PROMOTION',
  'NEW_ARRIVALS',
  'FEATURED_COLLECTION',
  'PRODUCT_SPOTLIGHT',
  'SPECIAL_OFFER',
  'GENERAL_ANNOUNCEMENT'
);

-- CreateEnum
CREATE TYPE "MarketingCampaignStatus" AS ENUM (
  'DRAFT',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'EXPIRED',
  'ARCHIVED'
);

-- CreateEnum
CREATE TYPE "MarketingDestinationType" AS ENUM (
  'SHOP_ALL',
  'PRODUCT',
  'COLLECTION',
  'INTERNAL_PAGE',
  'NONE'
);

-- CreateEnum
CREATE TYPE "MarketingPlacement" AS ENUM (
  'HOMEPAGE_BANNER',
  'ANNOUNCEMENT_BAR'
);

-- CreateTable
CREATE TABLE "MarketingCampaign" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "MarketingCampaignType" NOT NULL DEFAULT 'SEASONAL_PROMOTION',
  "headline" TEXT,
  "message" TEXT,
  "announcementText" TEXT,
  "imageUrl" TEXT,
  "buttonText" TEXT,
  "destinationType" "MarketingDestinationType" NOT NULL DEFAULT 'SHOP_ALL',
  "destinationValue" TEXT,
  "placements" "MarketingPlacement"[] NOT NULL DEFAULT ARRAY[]::"MarketingPlacement"[],
  "priority" INTEGER NOT NULL DEFAULT 50,
  "status" "MarketingCampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "ctaClicks" INTEGER NOT NULL DEFAULT 0,
  "lastClickedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketingCampaign_priority_check" CHECK ("priority" >= 1 AND "priority" <= 1000),
  CONSTRAINT "MarketingCampaign_ctaClicks_check" CHECK ("ctaClicks" >= 0),
  CONSTRAINT "MarketingCampaign_date_window_check" CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt")
);

-- CreateIndex
CREATE INDEX "MarketingCampaign_businessId_status_priority_idx" ON "MarketingCampaign"("businessId", "status", "priority");

-- CreateIndex
CREATE INDEX "MarketingCampaign_businessId_status_startsAt_endsAt_idx" ON "MarketingCampaign"("businessId", "status", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "MarketingCampaign_businessId_updatedAt_idx" ON "MarketingCampaign"("businessId", "updatedAt");

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
