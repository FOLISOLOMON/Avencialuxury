-- CreateEnum
CREATE TYPE "AccountCategory" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "JournalStatus" AS ENUM ('DRAFT', 'POSTED', 'ABORTED');

-- CreateEnum
CREATE TYPE "FinancialEventType" AS ENUM (
    'SALE_CHECKOUT',
    'SALE_PAYMENT',
    'DEBT_PAYMENT',
    'EXPENSE_PAYMENT',
    'EXPENSE_ACCRUAL',
    'BANK_DEPOSIT',
    'INTERNAL_TRANSFER',
    'INVENTORY_PURCHASE',
    'INVENTORY_ADJUSTMENT',
    'OWNER_DISTRIBUTION',
    'CUSTOMER_REFUND',
    'REVERSAL',
    'MIGRATION_OPENING_BALANCE'
);

-- CreateTable Account
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "AccountCategory" NOT NULL,
    "normalBalance" "NormalBalance" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable FinancialEvent
CREATE TABLE "FinancialEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "eventType" "FinancialEventType" NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "eventSequence" INTEGER NOT NULL DEFAULT 1,
    "eventDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable JournalTransaction
CREATE TABLE "JournalTransaction" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "transactionNumber" TEXT NOT NULL,
    "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT,
    "status" "JournalStatus" NOT NULL DEFAULT 'DRAFT',
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable JournalEntry
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lineNumber" INTEGER NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable JournalReversal
CREATE TABLE "JournalReversal" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "originalTransactionId" TEXT NOT NULL,
    "reversalTransactionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalReversal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_businessId_code_key" ON "Account"("businessId", "code");
CREATE UNIQUE INDEX "Account_id_businessId_key" ON "Account"("id", "businessId");
CREATE INDEX "Account_businessId_category_idx" ON "Account"("businessId", "category");
CREATE INDEX "Account_businessId_isActive_idx" ON "Account"("businessId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEvent_idempotencyKey_key" ON "FinancialEvent"("idempotencyKey");
CREATE UNIQUE INDEX "FinancialEvent_businessId_sourceType_sourceId_eventType_eventSequence_key" ON "FinancialEvent"("businessId", "sourceType", "sourceId", "eventType", "eventSequence");
CREATE INDEX "FinancialEvent_businessId_eventType_idx" ON "FinancialEvent"("businessId", "eventType");
CREATE INDEX "FinancialEvent_businessId_eventDate_idx" ON "FinancialEvent"("businessId", "eventDate");
CREATE INDEX "FinancialEvent_sourceType_sourceId_idx" ON "FinancialEvent"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalTransaction_businessId_transactionNumber_key" ON "JournalTransaction"("businessId", "transactionNumber");
CREATE UNIQUE INDEX "JournalTransaction_id_businessId_key" ON "JournalTransaction"("id", "businessId");
CREATE INDEX "JournalTransaction_businessId_status_idx" ON "JournalTransaction"("businessId", "status");
CREATE INDEX "JournalTransaction_businessId_transactionDate_idx" ON "JournalTransaction"("businessId", "transactionDate");
CREATE INDEX "JournalTransaction_businessId_eventId_idx" ON "JournalTransaction"("businessId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_transactionId_lineNumber_key" ON "JournalEntry"("transactionId", "lineNumber");
CREATE INDEX "JournalEntry_businessId_idx" ON "JournalEntry"("businessId");
CREATE INDEX "JournalEntry_transactionId_idx" ON "JournalEntry"("transactionId");
CREATE INDEX "JournalEntry_accountId_idx" ON "JournalEntry"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalReversal_originalTransactionId_key" ON "JournalReversal"("originalTransactionId");
CREATE UNIQUE INDEX "JournalReversal_reversalTransactionId_key" ON "JournalReversal"("reversalTransactionId");
CREATE INDEX "JournalReversal_businessId_idx" ON "JournalReversal"("businessId");
CREATE INDEX "JournalReversal_reversedAt_idx" ON "JournalReversal"("reversedAt");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialEvent" ADD CONSTRAINT "FinancialEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "FinancialEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "JournalTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "JournalReversal" ADD CONSTRAINT "JournalReversal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalReversal" ADD CONSTRAINT "JournalReversal_originalTransactionId_fkey" FOREIGN KEY ("originalTransactionId") REFERENCES "JournalTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "JournalReversal" ADD CONSTRAINT "JournalReversal_reversalTransactionId_fkey" FOREIGN KEY ("reversalTransactionId") REFERENCES "JournalTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =========================================================================
-- ADVANCED POSTGRESQL FINANCIAL INTEGRITY TRIGGERS & CONSTRAINTS
-- =========================================================================

-- 1. Check Constraint: Positive amounts and mutually exclusive debit/credit
ALTER TABLE "JournalEntry" 
ADD CONSTRAINT "chk_journal_entry_amounts" 
CHECK (
    (debit > 0 AND credit = 0) OR 
    (credit > 0 AND debit = 0)
);

-- 2. Check Constraint: Reversal self-reference prevention
ALTER TABLE "JournalReversal"
ADD CONSTRAINT "chk_reversal_not_self"
CHECK ("originalTransactionId" <> "reversalTransactionId");

-- 3. Trigger Function: Enforce immutable posted transactions
CREATE OR REPLACE FUNCTION prevent_posted_transaction_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'POSTED' THEN
            RAISE EXCEPTION 'Accounting Law Violation: Deletion of POSTED journal transaction (%) is prohibited.', OLD.id;
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        -- Only allow transition from DRAFT -> POSTED or DRAFT -> ABORTED
        IF OLD.status = 'POSTED' THEN
            RAISE EXCEPTION 'Accounting Law Violation: Direct modification of POSTED journal transaction (%) is prohibited.', OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_posted_transaction
BEFORE UPDATE OR DELETE ON "JournalTransaction"
FOR EACH ROW EXECUTE FUNCTION prevent_posted_transaction_mutation();

-- 4. Trigger Function: Enforce immutable posted journal entries
CREATE OR REPLACE FUNCTION prevent_posted_entry_mutation()
RETURNS TRIGGER AS $$
DECLARE
    v_status "JournalStatus";
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT status INTO v_status FROM "JournalTransaction" WHERE id = OLD."transactionId";
        IF v_status = 'POSTED' THEN
            RAISE EXCEPTION 'Accounting Law Violation: Cannot delete journal entries belonging to a POSTED transaction.';
        END IF;
    ELSE
        SELECT status INTO v_status FROM "JournalTransaction" WHERE id = NEW."transactionId";
        IF v_status = 'POSTED' THEN
            RAISE EXCEPTION 'Accounting Law Violation: Cannot insert or update journal entries belonging to a POSTED transaction.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_posted_entry
BEFORE INSERT OR UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_posted_entry_mutation();

-- 5. Trigger Function: Deferred Transaction Balance Verification at Commit
CREATE OR REPLACE FUNCTION verify_journal_balance_at_commit()
RETURNS TRIGGER AS $$
DECLARE
    v_debit_sum NUMERIC(12,2);
    v_credit_sum NUMERIC(12,2);
    v_count INT;
    v_mismatch_count INT;
BEGIN
    -- Only evaluate when status is POSTED
    IF NEW.status = 'POSTED' THEN
        -- Verify minimum 2 lines and exact debit == credit
        SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*)
        INTO v_debit_sum, v_credit_sum, v_count
        FROM "JournalEntry"
        WHERE "transactionId" = NEW.id;

        IF v_count < 2 THEN
            RAISE EXCEPTION 'Financial Integrity Error: Posted transaction (%) must contain at least 2 entries. Found: %', NEW.id, v_count;
        END IF;

        IF v_debit_sum <> v_credit_sum THEN
            RAISE EXCEPTION 'Financial Imbalance Error: Transaction (%) debits (%) do not equal credits (%). Variance: %', 
                NEW.id, v_debit_sum, v_credit_sum, (v_debit_sum - v_credit_sum);
        END IF;

        IF v_debit_sum <= 0 THEN
            RAISE EXCEPTION 'Financial Integrity Error: Transaction (%) total value must be positive.', NEW.id;
        END IF;

        -- Tenant isolation check: Ensure all entry businessIds and account businessIds match transaction businessId
        SELECT COUNT(*) INTO v_mismatch_count
        FROM "JournalEntry" je
        JOIN "Account" a ON je."accountId" = a.id
        WHERE je."transactionId" = NEW.id 
          AND (je."businessId" <> NEW."businessId" OR a."businessId" <> NEW."businessId");

        IF v_mismatch_count > 0 THEN
            RAISE EXCEPTION 'Cross-Tenant Violation: Transaction (%) has % entries referencing other business accounts.', NEW.id, v_mismatch_count;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_verify_journal_balance
AFTER INSERT OR UPDATE OF status ON "JournalTransaction"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_journal_balance_at_commit();

-- 6. Trigger Function: Prevent Deletion or Mutation of JournalReversal Links
CREATE OR REPLACE FUNCTION prevent_reversal_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Accounting Law Violation: Modification or deletion of JournalReversal records is prohibited.';
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_reversals
BEFORE UPDATE OR DELETE ON "JournalReversal"
FOR EACH ROW EXECUTE FUNCTION prevent_reversal_mutation();
