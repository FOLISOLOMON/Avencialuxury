-- Phase 2B.4 Stage 3: Supplier Invoices, Accounts Payable & Supplier Credits
-- CreateEnums
CREATE TYPE "SupplierInvoiceStatus" AS ENUM ('DRAFT', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'REVERSED');
CREATE TYPE "SupplierInvoiceLineType" AS ENUM ('OPERATING_EXPENSE', 'GOODS_INVENTORY');
CREATE TYPE "SupplierPaymentStatus" AS ENUM ('POSTED', 'REVERSED');
CREATE TYPE "SupplierCreditStatus" AS ENUM ('DRAFT', 'POSTED', 'PARTIALLY_APPLIED', 'FULLY_APPLIED', 'CANCELLED', 'REVERSED');
CREATE TYPE "SupplierCreditLineType" AS ENUM ('OPERATING_EXPENSE_REVERSAL', 'GOODS_INVENTORY_ADJUSTMENT');
CREATE TYPE "SupplierCreditApplicationStatus" AS ENUM ('APPLIED', 'REVERSED', 'REALLOCATED');

-- CreateTable SupplierInvoice
CREATE TABLE "SupplierInvoice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "totalAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paidAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "creditedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "creditedAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "status" "SupplierInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "createdById" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "journalEntryId" TEXT,
    "reversalReason" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalJournalId" TEXT,
    "compensatingInvoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierInvoiceLine
CREATE TABLE "SupplierInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "lineType" "SupplierInvoiceLineType" NOT NULL DEFAULT 'OPERATING_EXPENSE',
    "debitAccountCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierPayment
CREATE TABLE "SupplierPayment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "paymentReference" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "totalAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "tenderCode" TEXT NOT NULL,
    "status" "SupplierPaymentStatus" NOT NULL DEFAULT 'POSTED',
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "createdById" TEXT,
    "journalEntryId" TEXT,
    "reversalReason" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalJournalId" TEXT,
    "compensatingPaymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierInvoicePayment
CREATE TABLE "SupplierInvoicePayment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierInvoicePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierCredit
CREATE TABLE "SupplierCredit" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "creditNumber" TEXT NOT NULL,
    "creditDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "totalAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "appliedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "appliedAmountPesewas" BIGINT NOT NULL DEFAULT 0,
    "status" "SupplierCreditStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "createdById" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "journalEntryId" TEXT,
    "reversalReason" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalJournalId" TEXT,
    "compensatingCreditId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierCreditLine
CREATE TABLE "SupplierCreditLine" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "lineType" "SupplierCreditLineType" NOT NULL DEFAULT 'OPERATING_EXPENSE_REVERSAL',
    "creditAccountCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierCreditApplication
CREATE TABLE "SupplierCreditApplication" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "status" "SupplierCreditApplicationStatus" NOT NULL DEFAULT 'APPLIED',
    "reversalReason" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reallocatedToId" TEXT,
    "reallocatedFromId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCreditApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierCreditAllocationCorrection
CREATE TABLE "SupplierCreditAllocationCorrection" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "sourceApplicationId" TEXT NOT NULL,
    "targetApplicationId" TEXT NOT NULL,
    "originalInvoiceId" TEXT NOT NULL,
    "destinationInvoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "correctedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditAllocationCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable SupplierCreditApplicationReversal
CREATE TABLE "SupplierCreditApplicationReversal" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amountPesewas" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "reversedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditApplicationReversal_pkey" PRIMARY KEY ("id")
);

-- Constraints and Indexes
CREATE UNIQUE INDEX "SupplierInvoice_businessId_invoiceNumber_key" ON "SupplierInvoice"("businessId", "invoiceNumber");
CREATE INDEX "SupplierInvoice_businessId_status_idx" ON "SupplierInvoice"("businessId", "status");
CREATE INDEX "SupplierInvoice_businessId_supplierId_idx" ON "SupplierInvoice"("businessId", "supplierId");
CREATE INDEX "SupplierInvoice_businessId_invoiceDate_idx" ON "SupplierInvoice"("businessId", "invoiceDate");

CREATE UNIQUE INDEX "SupplierInvoiceLine_invoiceId_lineNumber_key" ON "SupplierInvoiceLine"("invoiceId", "lineNumber");
CREATE INDEX "SupplierInvoiceLine_invoiceId_idx" ON "SupplierInvoiceLine"("invoiceId");

CREATE UNIQUE INDEX "SupplierPayment_idempotencyKey_key" ON "SupplierPayment"("idempotencyKey");
CREATE INDEX "SupplierPayment_businessId_supplierId_idx" ON "SupplierPayment"("businessId", "supplierId");
CREATE INDEX "SupplierPayment_businessId_status_idx" ON "SupplierPayment"("businessId", "status");
CREATE INDEX "SupplierPayment_businessId_paymentDate_idx" ON "SupplierPayment"("businessId", "paymentDate");

CREATE INDEX "SupplierInvoicePayment_businessId_idx" ON "SupplierInvoicePayment"("businessId");
CREATE INDEX "SupplierInvoicePayment_paymentId_idx" ON "SupplierInvoicePayment"("paymentId");
CREATE INDEX "SupplierInvoicePayment_invoiceId_idx" ON "SupplierInvoicePayment"("invoiceId");

CREATE UNIQUE INDEX "SupplierCredit_businessId_creditNumber_key" ON "SupplierCredit"("businessId", "creditNumber");
CREATE INDEX "SupplierCredit_businessId_status_idx" ON "SupplierCredit"("businessId", "status");
CREATE INDEX "SupplierCredit_businessId_supplierId_idx" ON "SupplierCredit"("businessId", "supplierId");

CREATE UNIQUE INDEX "SupplierCreditLine_creditId_lineNumber_key" ON "SupplierCreditLine"("creditId", "lineNumber");
CREATE INDEX "SupplierCreditLine_creditId_idx" ON "SupplierCreditLine"("creditId");

CREATE INDEX "SupplierCreditApplication_businessId_idx" ON "SupplierCreditApplication"("businessId");
CREATE INDEX "SupplierCreditApplication_creditId_idx" ON "SupplierCreditApplication"("creditId");
CREATE INDEX "SupplierCreditApplication_invoiceId_idx" ON "SupplierCreditApplication"("invoiceId");
CREATE INDEX "SupplierCreditApplication_status_idx" ON "SupplierCreditApplication"("status");

CREATE INDEX "SupplierCreditAllocationCorrection_businessId_idx" ON "SupplierCreditAllocationCorrection"("businessId");
CREATE INDEX "SupplierCreditAllocationCorrection_creditId_idx" ON "SupplierCreditAllocationCorrection"("creditId");
CREATE INDEX "SupplierCreditAllocationCorrection_sourceApplicationId_idx" ON "SupplierCreditAllocationCorrection"("sourceApplicationId");
CREATE INDEX "SupplierCreditAllocationCorrection_targetApplicationId_idx" ON "SupplierCreditAllocationCorrection"("targetApplicationId");
CREATE INDEX "SupplierCreditAllocationCorrection_originalInvoiceId_idx" ON "SupplierCreditAllocationCorrection"("originalInvoiceId");
CREATE INDEX "SupplierCreditAllocationCorrection_destinationInvoiceId_idx" ON "SupplierCreditAllocationCorrection"("destinationInvoiceId");

CREATE UNIQUE INDEX "SupplierCreditApplicationReversal_applicationId_key" ON "SupplierCreditApplicationReversal"("applicationId");
CREATE INDEX "SupplierCreditApplicationReversal_businessId_idx" ON "SupplierCreditApplicationReversal"("businessId");
CREATE INDEX "SupplierCreditApplicationReversal_creditId_idx" ON "SupplierCreditApplicationReversal"("creditId");
CREATE INDEX "SupplierCreditApplicationReversal_invoiceId_idx" ON "SupplierCreditApplicationReversal"("invoiceId");
CREATE INDEX "SupplierCreditApplicationReversal_applicationId_idx" ON "SupplierCreditApplicationReversal"("applicationId");

-- Foreign Keys
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoiceLine" ADD CONSTRAINT "SupplierInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoicePayment" ADD CONSTRAINT "SupplierInvoicePayment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierInvoicePayment" ADD CONSTRAINT "SupplierInvoicePayment_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SupplierPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierInvoicePayment" ADD CONSTRAINT "SupplierInvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierCreditLine" ADD CONSTRAINT "SupplierCreditLine_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SupplierCreditApplication" ADD CONSTRAINT "SupplierCreditApplication_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierCreditApplication" ADD CONSTRAINT "SupplierCreditApplication_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierCreditApplication" ADD CONSTRAINT "SupplierCreditApplication_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierCreditAllocationCorrection" ADD CONSTRAINT "SupplierCreditAllocationCorrection_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierCreditAllocationCorrection" ADD CONSTRAINT "SupplierCreditAllocationCorrection_sourceApplicationId_fkey" FOREIGN KEY ("sourceApplicationId") REFERENCES "SupplierCreditApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierCreditAllocationCorrection" ADD CONSTRAINT "SupplierCreditAllocationCorrection_targetApplicationId_fkey" FOREIGN KEY ("targetApplicationId") REFERENCES "SupplierCreditApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierCreditApplicationReversal" ADD CONSTRAINT "SupplierCreditApplicationReversal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierCreditApplicationReversal" ADD CONSTRAINT "SupplierCreditApplicationReversal_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "SupplierCreditApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
