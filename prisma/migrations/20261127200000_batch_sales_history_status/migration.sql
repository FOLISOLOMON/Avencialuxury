-- Phase 2B.4 Stage 1 Integrity Closure: Batch Sales History Status Migration
-- CreateEnum
CREATE TYPE "BatchSalesHistoryStatus" AS ENUM ('UNVERIFIED_LEGACY', 'VERIFIED_UNSOLD', 'COMMENCED');

-- AlterTable
ALTER TABLE "Batch" ADD COLUMN "salesHistoryStatus" "BatchSalesHistoryStatus" NOT NULL DEFAULT 'UNVERIFIED_LEGACY';
