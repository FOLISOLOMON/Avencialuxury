-- CreateEnum
CREATE TYPE "CustomerInterestStatus" AS ENUM ('ACTIVE', 'FULFILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CustomerInterestPriority" AS ENUM ('NORMAL', 'HIGH');

-- CreateEnum
CREATE TYPE "CustomerInterestSource" AS ENUM ('STAFF_RECORDED', 'CUSTOMER_REQUEST');

-- CreateEnum
CREATE TYPE "StockArrivalSourceType" AS ENUM ('SHIPMENT_RECEIPT', 'BATCH_CREATE', 'BATCH_ITEM_ADD', 'PRODUCT_INITIAL_STOCK');

-- CreateEnum
CREATE TYPE "StockArrivalEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "MatchContactStatus" AS ENUM ('NOT_CONTACTED', 'WHATSAPP_OPENED', 'MARKED_CONTACTED', 'CUSTOMER_RESPONDED', 'PURCHASED', 'NOT_INTERESTED', 'DISMISSED');

-- AlterEnum
ALTER TYPE "WhatsAppMessageType" ADD VALUE 'NEW_STOCK_MATCH';

-- AlterTable
ALTER TABLE "NotificationSetting" ADD COLUMN     "newStockMatchEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "concentration" TEXT,
ADD COLUMN     "fragranceFamily" TEXT,
ADD COLUMN     "fragranceNotes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "occasionTags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "CustomerPreferenceProfile" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "generalNewStockConsent" BOOLEAN NOT NULL DEFAULT false,
    "generalConsentUpdatedAt" TIMESTAMP(3),
    "generalConsentUpdatedById" TEXT,
    "generalConsentNotes" TEXT,
    "manualPreferredBrands" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualFragranceFamilies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualFragranceNotes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualConcentrations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualBottleSizes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualOccasions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "budgetMin" DECIMAL(12,2),
    "budgetMax" DECIMAL(12,2),
    "staffNotes" TEXT,
    "manualUpdatedAt" TIMESTAMP(3),
    "manualUpdatedById" TEXT,
    "derivedPreferredBrands" JSONB,
    "derivedFragranceFamilies" JSONB,
    "derivedFragranceNotes" JSONB,
    "derivedCategories" JSONB,
    "derivedConcentrations" JSONB,
    "derivedBottleSizes" JSONB,
    "derivedPurchasedProducts" JSONB,
    "derivedAverageSpend" DECIMAL(12,2),
    "derivedLastPurchaseAt" TIMESTAMP(3),
    "derivedValidOrderCount" INTEGER NOT NULL DEFAULT 0,
    "derivedNetUnitsCount" INTEGER NOT NULL DEFAULT 0,
    "derivedUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerPreferenceProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerInterestedProduct" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "status" "CustomerInterestStatus" NOT NULL DEFAULT 'ACTIVE',
    "priority" "CustomerInterestPriority" NOT NULL DEFAULT 'NORMAL',
    "source" "CustomerInterestSource" NOT NULL DEFAULT 'STAFF_RECORDED',
    "notifyOnRestock" BOOLEAN NOT NULL DEFAULT false,
    "notifyConsentRecordedAt" TIMESTAMP(3),
    "notifyConsentRecordedById" TEXT,
    "notes" TEXT,
    "recordedById" TEXT,
    "fulfilledAt" TIMESTAMP(3),
    "fulfilledBySaleId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerInterestedProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockArrivalEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "sourceType" "StockArrivalSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "batchId" TEXT,
    "quantityReceived" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "StockArrivalEventStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMP(3),
    "lastError" TEXT,
    "matchCount" INTEGER NOT NULL DEFAULT 0,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockArrivalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerStockMatch" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "arrivalEventId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "priorityTier" INTEGER NOT NULL,
    "matchScore" INTEGER NOT NULL,
    "matchReasons" JSONB NOT NULL,
    "contactStatus" "MatchContactStatus" NOT NULL DEFAULT 'NOT_CONTACTED',
    "arrivalSequence" INTEGER NOT NULL DEFAULT 1,
    "supersededByMatchId" TEXT,
    "refreshedAt" TIMESTAMP(3),
    "whatsappOpenedAt" TIMESTAMP(3),
    "contactedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "dismissReason" TEXT,
    "lastUpdatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerStockMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerMatchContactLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "previousStatus" "MatchContactStatus",
    "newStatus" "MatchContactStatus" NOT NULL,
    "whatsAppLogId" TEXT,
    "preparedMessage" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerMatchContactLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPreferenceProfile_customerId_key" ON "CustomerPreferenceProfile"("customerId");

-- CreateIndex
CREATE INDEX "CustomerPreferenceProfile_businessId_idx" ON "CustomerPreferenceProfile"("businessId");

-- CreateIndex
CREATE INDEX "CustomerPreferenceProfile_businessId_generalNewStockConsent_idx" ON "CustomerPreferenceProfile"("businessId", "generalNewStockConsent");

-- CreateIndex
CREATE INDEX "CustomerInterestedProduct_businessId_customerId_status_idx" ON "CustomerInterestedProduct"("businessId", "customerId", "status");

-- CreateIndex
CREATE INDEX "CustomerInterestedProduct_businessId_productId_status_idx" ON "CustomerInterestedProduct"("businessId", "productId", "status");

-- CreateIndex
CREATE INDEX "CustomerInterestedProduct_businessId_status_createdAt_idx" ON "CustomerInterestedProduct"("businessId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerInterestedProduct_active_unique_idx" ON "CustomerInterestedProduct"("businessId", "customerId", "productId") WHERE "status" = 'ACTIVE';

-- CreateIndex
CREATE INDEX "StockArrivalEvent_businessId_status_nextRetryAt_idx" ON "StockArrivalEvent"("businessId", "status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "StockArrivalEvent_businessId_productId_createdAt_idx" ON "StockArrivalEvent"("businessId", "productId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockArrivalEvent_businessId_idempotencyKey_key" ON "StockArrivalEvent"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CustomerStockMatch_businessId_contactStatus_createdAt_idx" ON "CustomerStockMatch"("businessId", "contactStatus", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerStockMatch_businessId_productId_customerId_idx" ON "CustomerStockMatch"("businessId", "productId", "customerId");

-- CreateIndex
CREATE INDEX "CustomerStockMatch_businessId_customerId_idx" ON "CustomerStockMatch"("businessId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerStockMatch_arrivalEventId_customerId_key" ON "CustomerStockMatch"("arrivalEventId", "customerId");

-- CreateIndex
CREATE INDEX "CustomerMatchContactLog_businessId_createdAt_idx" ON "CustomerMatchContactLog"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerMatchContactLog_matchId_createdAt_idx" ON "CustomerMatchContactLog"("matchId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerMatchContactLog_businessId_customerId_idx" ON "CustomerMatchContactLog"("businessId", "customerId");

-- AddForeignKey
ALTER TABLE "CustomerPreferenceProfile" ADD CONSTRAINT "CustomerPreferenceProfile_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPreferenceProfile" ADD CONSTRAINT "CustomerPreferenceProfile_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInterestedProduct" ADD CONSTRAINT "CustomerInterestedProduct_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInterestedProduct" ADD CONSTRAINT "CustomerInterestedProduct_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInterestedProduct" ADD CONSTRAINT "CustomerInterestedProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockArrivalEvent" ADD CONSTRAINT "StockArrivalEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockArrivalEvent" ADD CONSTRAINT "StockArrivalEvent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockArrivalEvent" ADD CONSTRAINT "StockArrivalEvent_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerStockMatch" ADD CONSTRAINT "CustomerStockMatch_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerStockMatch" ADD CONSTRAINT "CustomerStockMatch_arrivalEventId_fkey" FOREIGN KEY ("arrivalEventId") REFERENCES "StockArrivalEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerStockMatch" ADD CONSTRAINT "CustomerStockMatch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerStockMatch" ADD CONSTRAINT "CustomerStockMatch_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMatchContactLog" ADD CONSTRAINT "CustomerMatchContactLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMatchContactLog" ADD CONSTRAINT "CustomerMatchContactLog_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "CustomerStockMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMatchContactLog" ADD CONSTRAINT "CustomerMatchContactLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMatchContactLog" ADD CONSTRAINT "CustomerMatchContactLog_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMatchContactLog" ADD CONSTRAINT "CustomerMatchContactLog_whatsAppLogId_fkey" FOREIGN KEY ("whatsAppLogId") REFERENCES "WhatsAppLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;
