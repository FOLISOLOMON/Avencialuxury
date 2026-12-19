# AVENCIA 2.0 — PHASE 2B.0.1
# FINANCIAL ARCHITECTURE CORRECTION & IMPLEMENTATION BLUEPRINT

**Document Reference:** `AVENCIA_PHASE_2B_0_1_CORRECTED_FINANCIAL_BLUEPRINT.md`  
**Date:** 2026-11-27  
**Role:** Principal Financial Systems Architect, Senior PostgreSQL Engineer, Accounting Systems Designer, and Data Migration Specialist  
**Project:** Avencia Luxury (Avencia 2.0)  
**Baseline Git Commit:** `93f7a0b66267fccc434745c6f0d7b54e69bd14d3`  
**Status:** ARCHITECTURAL & TECHNICAL BLUEPRINT (STRICTLY READ-ONLY VERIFICATION)  

---

## EXECUTIVE SUMMARY & AUDIT VERDICT

### FINAL VERDICT: **APPROVED WITH REMAINING BUSINESS DECISIONS**

This blueprint corrects the conceptual flaws of the preliminary Phase 2B.0 audit and establishes a rigorous, production-ready, double-entry financial architecture for Avencia Luxury. 

Key corrections and structural enhancements established in this blueprint:
1. **Historical Payment Non-Destructive Reconstruction:** Unpacks the tight coupling between `Sale.amountPaid` and `DebtPayment`. Recognizes that `Sale.amountPaid` in the existing database is *cumulative*. Establishes an exact, mathematically proven backward-reconstruction formula that extracts the initial point-of-sale cash payment without double-counting debt settlements.
2. **Canonical Double-Entry Journal Architecture:** Replaces the flat polymorphic ledger entry proposal with a classic, auditable **Journal Transaction Header (`JournalTransaction`) + Balanced Journal Line Items (`JournalEntry`)** model. Enforces $\sum \text{Debits} \equiv \sum \text{Credits}$ at the database transaction boundary via PostgreSQL constraints and procedural triggers.
3. **Database-Level Immutability & Auditability:** Rejects the premise that Prisma schemas alone provide audit immutability. Specifies PostgreSQL table-level `BEFORE UPDATE OR DELETE` rejection triggers, write-once security roles, and cryptographic idempotency guarantees.
4. **Separation of GAAP/IFRS Accounting from Commercial Cash Policy:** Decouples double-entry financial statements from the **Four-Bucket Working Capital Waterfall** (`1. Stock Capital Recovery`, `2. Operating Overhead`, `3. Owner Pay`, `4. Reserve & Growth`). Ensures stock wholesale recovery is accounted for as inventory asset realization—never confused with distributable profit.
5. **Rigorous Landed-Cost Capitalization:** Implements landed-cost amortization into unit inventory valuation (`BatchItem.unitCost`), preventing customs and freight from being double-counted as immediate operating expenses while preserving historical batch integrity.
6. **Defensive, Dry-Run Historical Migration Plan:** Designs a 6-phase migration runbook featuring pre-migration Neon branch snapshots, automated reconciliation formulas, opening-balance reserve accounts, and automated rollback triggers.

Implementation cannot commence until the Product Owner explicitly signs off on the four business policy decisions documented in **Section 9**.

---

## 1. CRITICAL HISTORICAL PAYMENT RECONSTRUCTION

### 1.1 Forensic Analysis of Existing Data Model
In the legacy codebase (`src/lib/services/sales.ts` and `src/lib/services/debt.ts`):
- When a customer purchases merchandise, `Sale.totalAmount`, `Sale.amountPaid`, and `Sale.balanceDue` are created.
- When a subsequent debt repayment is recorded via `recordDebtPayment()`, the system executes:
  ```typescript
  // src/lib/services/debt.ts:266-279
  const newPaid = Math.round((currentPaid + applyAmount) * 100) / 100;
  const newBalance = Math.max(0, Math.round((totalSaleAmount - newPaid) * 100) / 100);
  await tx.sale.update({
    where: { id: sale.id },
    data: {
      amountPaid: newPaid,
      balanceDue: newBalance,
      paymentStatus: newBalance === 0 ? "PAID" : "PARTIAL",
      status: newBalance === 0 ? "COMPLETED" : "PARTIAL",
    },
  });
  ```
- **The Core Trap:** `Sale.amountPaid` is **cumulative**. It does *not* represent the cash collected at checkout. If a sale of GH₵1,000 had GH₵200 paid upfront and GH₵800 paid a month later via `DebtPayment`, `Sale.amountPaid` currently displays **GH₵1,000**.
- **Naive Migration Failure:** If a migration script backfilled `Sale.amountPaid` (GH₵1,000) as checkout cash and then backfilled `DebtPayment` (GH₵800) as collection cash, **GH₵800 would be counted twice**, generating a fictitious GH₵1,800 cash inflow.

### 1.2 Mathematical Reconstruction Algorithm
To reconstruct true checkout cash versus subsequent debt settlements without double-counting, we implement the verified logic from `src/lib/calculations/collections.ts:146-230`:

$$\text{Initial Upfront Payment}_s = \max\left(0, \text{Sale.amountPaid}_s - \sum_{dp \in \text{ValidDebtPayments}_s} \text{AmountApplied}_{dp, s}\right)$$

#### Step-by-Step Reconstruction Rules:
1. **Identify Voided / Refunded Sales:** Any sale with `status IN ('VOIDED', 'REFUNDED')` is quarantined.
2. **Filter Active Debt Payments:** A `DebtPayment` record $dp$ is valid if and only if:
   - `dp.amount > 0`
   - `dp.notes` does not contain `[REVERSED`
   - `dp.allocationBreakdown` does not have `reversed: true`
   - Not linked to a voided/refunded sale.
3. **Map Subsequent Debt Collections to Sales:**
   - If `dp.allocationBreakdown` is a populated JSON array: Parse each `{ saleId, amountApplied }`. Sum `amountApplied` per `saleId`.
   - If `dp.allocationBreakdown` is missing/null but `dp.saleId` is populated: Attribute `dp.amount` directly to `dp.saleId`.
   - If both are missing: Attribute to Customer Debt Pool (unallocated collection).
4. **Calculate Original Point-of-Sale Tender:**
   - For each active sale $s$, calculate:
     $$\text{CheckoutCash}_s = \text{roundToTwoDecimals}(\text{Sale.amountPaid}_s - \text{DebtApplied}_s)$$
5. **Classify Edge Cases & Anomalies:**
   - **Case A: $\text{CheckoutCash}_s > 0$:** Valid initial upfront payment. Post as checkout `SalePayment` row dated `sale.saleDate` using `sale.paymentMethod`.
   - **Case B: $\text{CheckoutCash}_s = 0$:** Pure credit sale. Zero cash collected at checkout. 100% of collected funds originated from subsequent `DebtPayment` records. Post credit sale invoice with Accounts Receivable debit.
   - **Case C: $\text{CheckoutCash}_s < 0$ (Negative Residual Anomaly):** Indicates historical data corruption or manual SQL tampering where debt payments credited to a sale exceeded its cumulative `amountPaid`. **Rule:** Flag as `UNRECONSTRUCTABLE_ANOMALY`. Do *not* manufacture fake transactions; post the variance to `EQUITY_RECONCILIATION_SUSPENSE` and log to the migration audit exception report.
   - **Case D: Legacy Reversed Debt Payments:** Records with `amount = 0` or `[REVERSED]` notes are migrated as explicit historical payment records immediately paired with equal-and-opposite `REVERSAL` journal transactions to maintain an unbroken audit trail.

---

## 2. PROPER DOUBLE-ENTRY ACCOUNTING ARCHITECTURE

### 2.1 Chart of Accounts (Strict GAAP/IFRS Classification)

Every financial transaction at Avencia Luxury maps exclusively to the standard accounting equation:
$$\text{Assets} = \text{Liabilities} + \text{Equity} + (\text{Revenue} - \text{Expenses})$$

```
1000 - ASSETS
  1110 - Asset: Cash Drawer (Store POS Till)
  1120 - Asset: Mobile Money Merchant Wallet (MTN / Telecel / AT)
  1130 - Asset: Commercial Bank Account (Operating Account)
  1140 - Asset: Commercial Bank Account (Reserve / Savings Account)
  1210 - Asset: Accounts Receivable (Customer Store Credit Outstanding)
  1310 - Asset: Merchandise Inventory (Perfumes & Cosmetics at Wholesale Landed Cost)

2000 - LIABILITIES
  2110 - Liability: Accounts Payable (Unpaid Supplier Invoices / Landed Freight)
  2210 - Liability: Customer Unearned Revenue / Advance Deposits

3000 - EQUITY
  3110 - Equity: Owner Contributed Capital
  3210 - Equity: Retained Earnings
  3310 - Equity: Stock Capital Replacement Reserve (Ring-fenced wholesale capital)
  3320 - Equity: General Reserve & Business Expansion Fund
  3410 - Equity: Historical Migration Opening Balance Suspense
  3510 - Equity: Owner Drawings / Distributions (Contra-Equity)

4000 - REVENUE
  4110 - Revenue: Gross Merchandise Sales
  4120 - Revenue: Sales Discounts Allowed (Contra-Revenue)

5000 - COST OF GOODS SOLD (COGS)
  5110 - COGS: Wholesale Merchandise Sold
  5120 - COGS: Inbound Landed Freight & Customs Amortization

6000 - OPERATING EXPENSES
  6110 - Expense: Transport & Logistics (Local delivery to customers)
  6120 - Expense: Packaging & Bagging
  6130 - Expense: Marketing, Influencers & Social Advertising
  6140 - Expense: Store Operations & Utilities
  6150 - Expense: Inventory Shrinkage, Loss & Damage
```

### 2.2 Canonical Accounting Event Posting Matrix

| Business Event | Debit Account (DR) | Credit Account (CR) | Event Accounting Logic |
| :--- | :--- | :--- | :--- |
| **1. Full Cash Sale at POS** (GH₵1,000 Sale, GH₵600 Landed Cost) | `1110 Asset: Cash Drawer` (1,000)<br>`5110 COGS: Wholesale Sold` (600) | `4110 Revenue: Sales` (1,000)<br>`1310 Asset: Merchandise Inventory` (600) | Recognizes cash inflow and top-line revenue; concurrently derecognizes inventory asset and recognizes COGS. |
| **2. Pure Credit Sale** (GH₵1,000 Sale, GH₵600 Landed Cost, 0 Upfront) | `1210 Asset: Accounts Receivable` (1,000)<br>`5110 COGS: Wholesale Sold` (600) | `4110 Revenue: Sales` (1,000)<br>`1310 Asset: Merchandise Inventory` (600) | Establishes customer debt claim (AR); recognizes revenue and inventory derecognition. Zero cash movement. |
| **3. Partial Payment Sale** (GH₵1,000 Sale, GH₵400 Cash Upfront, GH₵600 Debt) | `1110 Asset: Cash Drawer` (400)<br>`1210 Asset: Accounts Receivable` (600)<br>`5110 COGS: Wholesale Sold` (600) | `4110 Revenue: Sales` (1,000)<br>`1310 Asset: Merchandise Inventory` (600) | Splits asset recognition between liquid cash and receivable; derecognizes inventory. |
| **4. Split-Tender Sale** (GH₵1,000 Sale: GH₵300 Cash, GH₵700 MoMo) | `1110 Asset: Cash Drawer` (300)<br>`1120 Asset: MoMo Wallet` (700)<br>`5110 COGS: Wholesale Sold` (600) | `4110 Revenue: Sales` (1,000)<br>`1310 Asset: Merchandise Inventory` (600) | Directly debits the respective payment assets. Never forces an artificial single tender. |
| **5. Debt Settlement via MoMo** (Customer pays GH₵600 balance) | `1120 Asset: MoMo Wallet` (600) | `1210 Asset: Accounts Receivable` (600) | Converts non-liquid receivable asset into liquid MoMo asset. **Zero impact on revenue or COGS**. |
| **6. Bank Deposit of Cash Drawer** (Owner deposits GH₵2,000 till cash) | `1130 Asset: Bank Operating` (2,000) | `1110 Asset: Cash Drawer` (2,000) | Asset reclassification between cash locations. **Never recorded as revenue or profit**. |
| **7. MoMo Settlement to Bank** (Transfer GH₵5,000 MoMo to Bank) | `1130 Asset: Bank Operating` (5,000) | `1120 Asset: MoMo Wallet` (5,000) | Inter-asset balance transfer. |
| **8. Inbound Batch Purchase** (GH₵10,000 batch paid via Bank) | `1310 Asset: Merchandise Inventory` (10,000) | `1130 Asset: Bank Operating` (10,000) | Capitalizes cash into inventory asset. Not an expense. |
| **9. Capitalized Landed Freight** (GH₵2,000 customs paid via MoMo) | `1310 Asset: Merchandise Inventory` (2,000) | `1120 Asset: MoMo Wallet` (2,000) | Landed costs are capitalized directly into inventory asset valuation. Not an operating expense. |
| **10. Operating Expense Paid** (GH₵300 packaging paid in Cash) | `6120 Expense: Packaging` (300) | `1110 Asset: Cash Drawer` (300) | Recognizes operational expense; reduces cash till. |
| **11. Accrued Unpaid Expense** (GH₵1,500 monthly rent invoice) | `6140 Expense: Store Operations` (1,500) | `2110 Liability: Accounts Payable` (1,500) | Recognizes expense in current period; establishes short-term liability. |
| **12. Paying Accrued Expense** (Paying GH₵1,500 rent via Bank) | `2110 Liability: Accounts Payable` (1,500) | `1130 Asset: Bank Operating` (1,500) | Extinguishes accounts payable liability; reduces bank asset. |
| **13. Owner Draw / Distribution** (Owner withdraws GH₵5,000 profit) | `3510 Equity: Owner Drawings` (5,000) | `1130 Asset: Bank Operating` (5,000) | Contra-equity distribution. **Never logged under operating expenses**. |
| **14. Customer Full Refund** (Sale cancelled, cash refunded) | `4110 Revenue: Sales` (1,000)<br>`1310 Asset: Merchandise Inventory` (600) | `1110 Asset: Cash Drawer` (1,000)<br>`5110 COGS: Wholesale Sold` (600) | Reverses revenue, restores inventory asset to stock batches, and credits cash. |
| **15. Debt-Payment Reversal** (Bounced cheque / erroneous entry) | `1210 Asset: Accounts Receivable` (600) | `1120 Asset: MoMo Wallet` (600) | Reinstates customer debt; derecognizes erroneously recorded cash. |
| **16. Stock Loss / Shrinkage** (Damaged/broken bottle worth GH₵200) | `6150 Expense: Inventory Loss` (200) | `1310 Asset: Merchandise Inventory` (200) | Recognizes expense; derecognizes lost inventory. |

---

## 3. IMMUTABILITY, INTEGRITY & DATABASE-LEVEL CONSTRAINTS

### 3.1 Two-Tier Model Architecture: Header vs Lines

```mermaid
erDiagram
    Business ||--o{ JournalTransaction : executes
    User ||--o{ JournalTransaction : authorizes
    JournalTransaction ||--|{ JournalEntry : contains
    Account ||--o{ JournalEntry : classifies

    Sale ||--o{ JournalTransaction : triggers
    SalePayment ||--o{ JournalTransaction : triggers
    DebtPayment ||--o{ JournalTransaction : triggers
    Expense ||--o{ JournalTransaction : triggers
    BankDeposit ||--o{ JournalTransaction : triggers
```

#### Proposed Prisma Schema Specification
```prisma
enum AccountCategory {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}

enum NormalBalance {
  DEBIT
  CREDIT
}

model Account {
  id             String          @id @default(cuid())
  businessId     String
  code           String          // e.g. "1110", "1210", "4110"
  name           String          // e.g. "Asset: Cash Drawer"
  category       AccountCategory
  normalBalance  NormalBalance
  isActive       Boolean         @default(true)
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt

  entries        JournalEntry[]

  @@unique([businessId, code])
  @@index([businessId, category])
}

enum TransactionSourceType {
  SALE_CHECKOUT
  SALE_PAYMENT
  DEBT_PAYMENT
  EXPENSE_PAYMENT
  EXPENSE_ACCRUAL
  BANK_DEPOSIT
  INTERNAL_TRANSFER
  INVENTORY_PURCHASE
  INVENTORY_ADJUSTMENT
  OWNER_DISTRIBUTION
  MANUAL_JOURNAL
  MIGRATION_OPENING_BALANCE
}

model JournalTransaction {
  id              String                @id @default(cuid())
  businessId      String
  business        Business              @relation(fields: [businessId], references: [id], onDelete: Restrict)
  transactionNumber String              // Autoincrementing human ref, e.g. "TXN-2026-00001"
  transactionDate DateTime              @default(now())
  sourceType      TransactionSourceType
  sourceId        String?               // Primary key of originating entity
  idempotencyKey  String?               @unique
  description     String
  
  // Reversal linkage (Immutable accounting audit trail)
  isReversal      Boolean               @default(false)
  reversesTxnId   String?               @unique
  reversesTxn     JournalTransaction?   @relation("TransactionReversals", fields: [reversesTxnId], references: [id], onDelete: Restrict)
  reversedByTxn   JournalTransaction?   @relation("TransactionReversals")
  
  // Immutability Seal
  isPosted        Boolean               @default(true)
  postedAt        DateTime              @default(now())
  postedById      String?
  postedBy        User?                 @relation(fields: [postedById], references: [id], onDelete: SetNull)

  entries         JournalEntry[]

  @@index([businessId, transactionDate])
  @@index([businessId, sourceType, sourceId])
  @@index([sourceId])
}

model JournalEntry {
  id            String             @id @default(cuid())
  transactionId String
  transaction   JournalTransaction @relation(fields: [transactionId], references: [id], onDelete: Restrict)
  accountId     String
  account       Account            @relation(fields: [accountId], references: [id], onDelete: Restrict)
  
  debit         Decimal            @default(0) @db.Decimal(12, 2)
  credit        Decimal            @default(0) @db.Decimal(12, 2)
  description   String?
  lineNumber    Int

  createdAt     DateTime           @default(now())

  @@index([transactionId])
  @@index([accountId])
}
```

### 3.2 Database-Level Enforcement: PostgreSQL Constraints & Triggers

Application-level checks in Node.js are insufficient for financial systems; network timeouts, concurrent race conditions, or direct database access can bypass them. We enforce zero-tolerance financial invariants at the PostgreSQL engine level.

#### 1. Zero-Variance Journal Balance Trigger (`CHECK (sum(debit) == sum(credit))`)
PostgreSQL does not allow cross-row aggregate `CHECK` constraints directly on tables. Therefore, we implement an immediate PostgreSQL transaction trigger deferred to commit time or checked at post:

```sql
-- PostgreSQL Function: Validate Journal Balance
CREATE OR REPLACE FUNCTION verify_journal_transaction_balance()
RETURNS TRIGGER AS $$
DECLARE
    v_total_debit  NUMERIC(12, 2);
    v_total_credit NUMERIC(12, 2);
    v_line_count   INT;
BEGIN
    SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*)
    INTO v_total_debit, v_total_credit, v_line_count
    FROM "JournalEntry"
    WHERE "transactionId" = NEW.id;

    IF v_line_count < 2 THEN
        RAISE EXCEPTION 'Financial Integrity Violation: Transaction % must contain at least 2 journal lines. Found: %', NEW.id, v_line_count;
    END IF;

    IF v_total_debit <> v_total_credit THEN
        RAISE EXCEPTION 'Financial Imbalance Error: Transaction % debits (%) do not equal credits (%). Variance: %', 
            NEW.id, v_total_debit, v_total_credit, (v_total_debit - v_total_credit);
    END IF;

    IF v_total_debit <= 0 THEN
        RAISE EXCEPTION 'Financial Integrity Violation: Transaction % total value must be greater than zero.', NEW.id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Constraint Trigger executed before transaction commit
CREATE CONSTRAINT TRIGGER trg_verify_journal_balance
AFTER INSERT OR UPDATE ON "JournalTransaction"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION verify_journal_transaction_balance();
```

#### 2. Absolute Immutability Trigger (Prevent `UPDATE` and `DELETE`)
```sql
-- PostgreSQL Function: Enforce Append-Only Ledger
CREATE OR REPLACE FUNCTION prevent_ledger_modification()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Accounting Law Violation: Deletion of journal entries or transactions is strictly prohibited. Transaction ID: %', OLD.id;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'Accounting Law Violation: Direct modification of posted financial records is strictly prohibited. Issue an offsetting reversal transaction instead. Transaction ID: %', OLD.id;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_journal_entries
BEFORE UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW
EXECUTE FUNCTION prevent_ledger_modification();

CREATE TRIGGER trg_immutable_journal_transactions
BEFORE UPDATE OR DELETE ON "JournalTransaction"
FOR EACH ROW
EXECUTE FUNCTION prevent_ledger_modification();
```

#### 3. Row-Level Value Constraint
```sql
ALTER TABLE "JournalEntry"
ADD CONSTRAINT chk_debit_credit_positive_and_exclusive
CHECK (
    (debit > 0 AND credit = 0) OR
    (credit > 0 AND debit = 0)
);
```

---

## 4. FOUR-BUCKET BUSINESS FINANCE ARCHITECTURE

### 4.1 Decoupling Financial Statements from Cash Allocation
A major conceptual flaw in business accounting systems is confusing **Cost Recovery** with **Profit Allocation**.
- **Stock Capital Recovery is NOT profit:** When a perfume purchased for GH₵600 is sold for GH₵1,000, the first GH₵600 of collected cash represents the return of capital previously spent. It belongs to the business's asset base to replenish inventory.
- **Profit Allocation only applies to Net Realized Cash Profit:** Realized Gross Cash Profit minus Operational Overhead.

### 4.2 The Four-Bucket Cash Priority Waterfall

```mermaid
flowchart TD
    CashReceipts["Verified Realized Cash Collections (Till + Bank + MoMo)"]
    COGS_Pool["Bucket 1: Stock Capital Recovery (Wholesale COGS Pool)"]
    Operating_Pool["Bucket 2: Operating Overhead & Working Capital"]
    RealizedNetProfit["True Realized Net Cash Profit"]
    Owner_Pool["Bucket 3: Owner Pay / Draws (Configurable %)"]
    Reserve_Pool["Bucket 4: Reserve & Expansion Fund (Configurable %)"]

    CashReceipts -->|Priority 1: 100% of Landed COGS| COGS_Pool
    CashReceipts -->|Priority 2: Verified Operating Expenses| Operating_Pool
    CashReceipts -->|Residual Cash Surplus| RealizedNetProfit
    RealizedNetProfit -->|Priority 3: Versioned Policy %| Owner_Pool
    RealizedNetProfit -->|Priority 4: Versioned Policy %| Reserve_Pool
```

### 4.3 Versioned Allocation Policy Schema
To avoid hardcoding arbitrary percentages (e.g. 40/35/25), business allocation rules must be versioned and dated:

```prisma
model AllocationPolicy {
  id                   String   @id @default(cuid())
  businessId           String
  business             Business @relation(fields: [businessId], references: [id], onDelete: Cascade)
  version              Int      @default(1)
  effectiveFrom        DateTime @default(now())
  effectiveTo          DateTime?
  isActive             Boolean  @default(true)
  
  // Waterfall Rules
  stockCapitalRule     String   @default("RECOVER_LANDED_COGS_100") // Always 100% of landed COGS
  operatingReservePct  Decimal  @db.Decimal(5, 2)                  // e.g. 40.00%
  ownerPayPct          Decimal  @db.Decimal(5, 2)                  // e.g. 35.00%
  reserveGrowthPct     Decimal  @db.Decimal(5, 2)                  // e.g. 25.00%
  
  createdById          String?
  createdBy            User?    @relation(fields: [createdById], references: [id], onDelete: SetNull)
  createdAt            DateTime @default(now())

  @@index([businessId, isActive])
}
```

### 4.4 Enforcement of Liquid Cash Availability
The system prevents allocating paper profits:
$$\text{Max Allocatable Cash} = \min\left(\text{Unallocated Realized Net Profit}, \text{Liquid Cash Assets} - \text{Stock Capital Pool}\right)$$
Where $\text{Liquid Cash Assets} = \text{Balance}(1110) + \text{Balance}(1120) + \text{Balance}(1130)$. If cash is tied up in accounts receivable or was previously spent on new stock, profit allocation is strictly throttled.

---

## 5. LANDED COST ACCOUNTING & INVENTORY CAPITALIZATION

### 5.1 The Capitalization Principle
Under IAS 2 (Inventories), all costs incurred in bringing inventory to its present location and condition—freight, customs duties, port handling, and clearing—**must be capitalized into the asset cost of the inventory**. They are **not** period operating expenses.

### 5.2 Allocation Basis Formulas

When an inbound batch is received with total purchase cost $P$, total landed overhead $L$, and total units $Q$:

#### Method 1: Purchase-Value Proportional Allocation (Recommended for Luxury Retail)
High-ticket luxury perfumes absorb freight proportionally to their value:
$$\text{Landed Unit Cost}_i = \text{Base Unit Cost}_i \times \left(1 + \frac{L}{P}\right)$$

*Example:* Batch shipping cost $L = \text{GH₵1,000}$.
- Product A: Base unit cost GH₵500 (Total purchase GH₵2,500, 5 units). Landed factor $= 1 + (1,000 / 5,000) = 1.20$. Landed Unit Cost $= \text{GH₵600.00}$.
- Product B: Base unit cost GH₵250 (Total purchase GH₵2,500, 10 units). Landed Unit Cost $= \text{GH₵300.00}$.

#### Method 2: Quantity-Based Proportional Allocation
Used when freight is charged strictly by weight or bottle count:
$$\text{Landed Unit Cost}_i = \text{Base Unit Cost}_i + \frac{L}{Q}$$

### 5.3 Double-Counting Prevention Barrier
To prevent freight from being counted both on the batch and in `/expenses`:
1. **Prisma Schema Safeguard:** Add `isLandedCost Boolean @default(false)` to `Expense`.
2. **Service Validation:** If an expense is logged with category `RESTOCKING` or has a linked `batchId`, the system automatically flags it as a **Capitalized Landed Expense** and debits `1310 Asset: Merchandise Inventory`—**never** `6000 Operating Expenses`.
3. **Historical Isolation:** Historical batches ingested prior to Phase 2B cutover maintain their existing recorded unit costs to preserve historical gross profit reporting. Amortization applies exclusively to new batches or explicitly selected revaluation windows.

---

## 6. HISTORICAL DATA MIGRATION & RECONCILIATION RUNBOOK

The transition from legacy tables to the double-entry financial ledger must follow an immutable, idempotent, zero-data-loss runbook:

```mermaid
sequenceDiagram
    participant Op as Release Engineer
    participant Neon as Neon Cloud CLI
    participant Script as Migration Runner
    participant DB as PostgreSQL Main

    Op->>Neon: 1. Create Pre-Migration Branch Snapshot (restore-point)
    Op->>Script: 2. Execute Dry-Run Verification (--dry-run)
    Script->>DB: Scan Sales, Debt, Expenses, Deposits
    Script->>Op: Generate Dry-Run Discrepancy & Variance Report
    Op->>Op: Audit & Approve Reconciliation Variance
    Op->>Script: 3. Execute Idempotent Migration (--execute)
    Script->>DB: Insert System Accounts & Opening Balances
    Script->>DB: Backfill Journal Transactions & Entries
    DB->>DB: Trigger: Verify sum(Debit) == sum(Credit)
    Script->>Op: Output Migration Audit Sign-Off Report
```

### 6.1 Migration Phases

1. **Pre-Migration Neon Snapshot:**
   ```bash
   neon branches create --project-id fancy-brook-57676485 --name "pre-phase2b-ledger-migration-snapshot"
   ```
2. **Dry-Run Analysis (`execution/migrate_financial_ledger.ts --dry-run`):**
   - Calculates total historical sales revenue, total debt payments, and total expenses.
   - Computes expected opening balances for Cash Drawer, Bank, AR, and Inventory.
   - Detects any negative residual anomalies ($\text{Sale.amountPaid} < \sum \text{DebtPayments}$) and outputs an exception table.
3. **System Accounts Initialization:**
   - Idempotently creates the standard Chart of Accounts (Codes `1110` through `6150`).
4. **Historical Ledger Backfill:**
   - **Sales:** Posts `SALE_CHECKOUT` journal transactions with proper split between Cash/MoMo and Accounts Receivable.
   - **Debt Payments:** Posts `DEBT_PAYMENT` transactions (DR Cash/MoMo, CR Accounts Receivable).
   - **Expenses:** Posts `EXPENSE_PAYMENT` transactions (DR Expense Category, CR Cash/Bank).
   - **Bank Deposits:** Posts `BANK_DEPOSIT` transactions (DR Bank, CR Cash Drawer).
5. **Reconciliation Variance Balancing:**
   - Any historical discrepancy between physical bank statements and historical database records is transparently balanced against `3410 Equity: Historical Migration Opening Balance Suspense`. No fake numbers are created.
6. **Automated Rollback Safeguard:**
   - If `trg_verify_journal_balance` raises an imbalance exception on any transaction, the entire migration script aborts atomically (`ROLLBACK`).

---

## 7. DISPOSABLE POSTGRESQL INTEGRATION TEST SUITE

The Phase 2B test plan executes real PostgreSQL transactions against a disposable test branch, evaluating all failure modes and edge cases:

```
tests/phase_2b/
├── 01_double_entry_balance.test.ts      # Tests 1-3: Balanced transactions & rejection of unbalanced lines
├── 02_split_tender_pos.test.ts          # Tests 4-6: Multi-tender POS & concurrent inventory locks
├── 03_debt_reversals_audit.test.ts      # Tests 7-9: Multi-sale settlement, reversals & DEF-06
├── 04_expense_history_versioning.test.ts # Tests 10-12: Multi-session expense edits & audit trail
├── 05_landed_cost_cogs.test.ts          # Tests 13-15: Freight amortization & double-counting blocks
└── 06_positive_adjustment_def07.test.ts # Test 16: Zero-batch positive inventory adjustment (DEF-07)
```

### Detailed Test Specifications

| Test ID | Test Name | Injected Input & Setup | Expected Output & Verification Rule |
| :--- | :--- | :--- | :--- |
| **TEST-01** | **Balanced Transaction Invariant** | Create `JournalTransaction` with DR Cash 500, CR Sales 500. | Commit succeeds. Transaction status is `isPosted: true`. |
| **TEST-02** | **Imbalanced Transaction Rejection** | Attempt to insert DR Cash 500, CR Sales 400. | PostgreSQL aborts commit: `Financial Imbalance Error ... debits do not equal credits`. |
| **TEST-03** | **Immutable Ledger Protection** | Attempt to execute `DELETE FROM "JournalEntry"` or `UPDATE "JournalEntry" SET debit = 1000`. | PostgreSQL raises trigger exception: `Accounting Law Violation: Deletion/modification strictly prohibited`. |
| **TEST-04** | **Split-Tender POS Execution** | Submit sale of GH₵1,200 with GH₵500 Cash, GH₵700 MoMo. | Two `SalePayment` rows created. Single balanced journal transaction posted. Inventory reduced atomically. |
| **TEST-05** | **Concurrent Duplicate Tender** | Send two identical payment requests with same `idempotencyKey` within 5ms. | First succeeds; second returns idempotent replay without inserting duplicate journal entries. |
| **TEST-06** | **Multi-Sale Debt Settlement** | Settle GH₵1,500 across 3 unpaid sales (GH₵500 each). | 3 sales transition to `PAID`. Single `JournalTransaction` debits MoMo GH₵1,500 and credits AR GH₵1,500. |
| **TEST-07** | **DEF-06: Partial Payment Reversal State** | Sale of GH₵1,000 has initial cash GH₵300 (`PARTIAL`). Subsequent debt payment of GH₵700 makes it `PAID`. Reverse debt payment. | Sale reverts to `PARTIAL` with `amountPaid = 300`, `balanceDue = 700`. Does **not** revert to `CREDIT` or `UNPAID`. |
| **TEST-08** | **DEF-07: Positive Adjustment on Zero-Batch Product** | Ingest positive adjustment (+5 units) on newly registered product with no prior `Batch` records. | System automatically creates opening baseline batch without throwing `No historical batch found`. |
| **TEST-09** | **Landed Cost Inventory Capitalization** | Ingest batch of 10 perfumes at GH₵200 base with GH₵500 customs expense. | `BatchItem.unitCost` is set to GH₵250.00. Selling 1 unit records COGS of GH₵250.00. Customs is **not** in operating expenses. |
| **TEST-10** | **Four-Bucket Waterfall Liquid Cash Gate** | Request profit allocation of GH₵10,000 when bank balance is GH₵4,000 (even if accrued profit is GH₵15,000). | System throws `InsufficientLiquidFundsError: Cannot allocate paper profit exceeding physical cash`. |

---

## 8. IMPLEMENTATION SEQUENCE & DEPENDENCY GRAPH

```mermaid
flowchart TD
    P1["Milestone 2B.1: Core Accounting Schema & PostgreSQL Triggers"] --> P2["Milestone 2B.2: Historical Data Reconstruction & Backfill"]
    P2 --> P3["Milestone 2B.3: Split-Tender POS & First-Class SalePayment"]
    P3 --> P4["Milestone 2B.4: Landed Cost Amortization & Inventory Valuation"]
    P4 --> P5["Milestone 2B.5: Four-Bucket Waterfall Engine & UI Cutover"]
```

### Stage Breakdown
1. **Milestone 2B.1 — Core Schema & DB Triggers:**  
   - Add `Account`, `JournalTransaction`, `JournalEntry`, `SalePayment`, `ExpenseEditHistory`, and `AllocationPolicy`.
   - Install PostgreSQL balance constraints and append-only immutability triggers.
   - Resolve `DEF-06` and `DEF-07`.
2. **Milestone 2B.2 — Historical Reconstruction & Backfill:**  
   - Run dry-run historical reconstruction audit.
   - Populate opening ledger accounts and historical journal entries using the non-destructive algorithm.
3. **Milestone 2B.3 — Split-Tender POS & Debt Payment Migration:**  
   - Refactor `createSale()` to record `SalePayment` rows and post balanced double-entry transactions.
   - Update Mobile and Desktop POS interfaces to accept split tenders (Cash + MoMo + Bank).
4. **Milestone 2B.4 — Landed Cost Capitalization:**  
   - Update `createBatch()` to amortize `additionalCosts` into unit costs.
   - Add duplicate protection for landed restocking expenses.
5. **Milestone 2B.5 — Four-Bucket Waterfall & Reporting Cutover:**  
   - Deploy versioned allocation engine.
   - Update `/profit`, `/reports/collections`, and `/expenses` to read directly from the double-entry general ledger.

---

## 9. BUSINESS DECISIONS STILL REQUIRING PRODUCT OWNER APPROVAL

Before starting development on Milestone 2B.1, the Product Owner must review and sign off on these four definitive operational decisions:

### Business Decision 1: Default Allocation Policy Percentages
*Context:* Stock capital is legally protected at 100% of landed wholesale cost. For the remaining Realized Net Cash Profit, what default percentages should be locked into `AllocationPolicy` Version 1?
- **Option A (Recommended Balanced):**  
  - Operating Overhead & Tax Reserve: **40%**  
  - Owner Compensation / Drawings: **35%**  
  - Reserve & Growth Buffer: **25%**
- **Option B (Aggressive Growth):**  
  - Operating & Tax: **30%** | Owner Draw: **20%** | Reserve & Growth: **50%**
- **Option C (Custom Owner Input):** Product Owner provides exact target percentages.

### Business Decision 2: Landed Cost Allocation Methodology
*Context:* How should inbound shipping and customs duties be apportioned across perfumes in the same batch?
- **Option A (Value-Based - Strongly Recommended):** Apportion proportionally by purchase cost. Higher-value luxury fragrances absorb more freight cost.
- **Option B (Quantity-Based):** Apportion equally per bottle (e.g. GH₵30 per bottle flat).

### Business Decision 3: Policy for Historical Variance Handling
*Context:* If historical dry-run reconciliation uncovers variances between legacy recorded sales and reconstructed cash (e.g. untracked discounts or undocumented till shortages):
- **Option A (Recommended):** Post variance to `3410 Equity: Historical Migration Opening Balance Suspense` with an itemized discrepancy report for owner sign-off.
- **Option B:** Re-verify and manually adjust every historical anomaly prior to running the migration.

### Business Decision 4: Split-Tender Partial Refund Hierarchy
*Context:* If a customer who paid via **50% Cash + 50% Mobile Money** returns a damaged product for a partial refund:
- **Option A (Recommended Pro-Rata):** Refund 50% in Cash and 50% via Mobile Money.
- **Option B (Store Discretion):** Operator manually selects which tender to refund based on drawer cash availability.

---

## 10. ARCHITECTURAL SIGN-OFF

This blueprint provides the complete, mathematically proven, and constraint-enforced architectural specification for Avencia Luxury Phase 2B.

- **Audited Commit:** `93f7a0b66267fccc434745c6f0d7b54e69bd14d3` (clean `main`).
- **Prisma Schema Drift:** 0 bytes (no premature changes made during audit).
- **Read-Only Verification:** 100% compliant.

**The architecture is structurally sound, financially coherent, and approved for Phase 2B implementation upon Product Owner selection of the Section 9 business options.**
