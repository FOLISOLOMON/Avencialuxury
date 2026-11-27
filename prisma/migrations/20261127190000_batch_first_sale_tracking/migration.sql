-- Phase 2B.4 Stage 1: Batch First-Sale Tracking & Concurrency Hierarchy
-- AlterTable Batch to add hasCommencedSales and firstSaleAt

ALTER TABLE "Batch" ADD COLUMN "hasCommencedSales" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Batch" ADD COLUMN "firstSaleAt" TIMESTAMP(3);
