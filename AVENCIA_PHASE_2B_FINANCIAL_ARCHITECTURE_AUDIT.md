# AVENCIA 2.0 — PHASE 2B.0
# FINANCIAL ARCHITECTURE & REALITY AUDIT REPORT

**Date:** 2026-11-27  
**Role:** Senior Financial Systems Architect, Principal Backend Engineer, PostgreSQL/Prisma Specialist, and Accounting Integrity Auditor  
**Project:** Avencia Luxury (Avencia 2.0)  
**Target Milestone:** Phase 2B — Financial Reconstruction Blueprint  
**Local Workspace Path:** `D:\Projects\Avencia Project`  
**Integration Baseline Commit:** `93f7a0b66267fccc434745c6f0d7b54e69bd14d3`  
**Status:** READ-ONLY COMPREHENSIVE ARCHITECTURAL AUDIT  

---

## EXECUTIVE SUMMARY & AUDIT VERDICT

### FINAL VERDICT: **READY WITH BUSINESS DECISIONS REQUIRED**

Phase 2A established essential data safety barriers: fail-closed authentication, server-rendered owner access checks, transaction-locked idempotency, atomic FIFO batch stock deductions, auditable expense corrections/voiding, and reversible multi-sale customer debt settlements. Furthermore, Phase 2A commits (`5c0f383`, `794b4fd`, `b68c493`, and `93f7a0b`) were verified, fast-forward integrated into local `main`, and published to `origin/main` (`FOLISOLOMON/Avencialuxury`).

However, the financial reality audit reveals that Avencia’s underlying accounting architecture remains fundamentally **hybrid and transitional**:
1. **No Double-Entry Cash Ledger:** Financial truth is currently computed on-the-fly by scanning and aggregating disparate tables (`Sale`, `DebtPayment`, `Expense`, `BankDeposit`, `DepositAllocation`, and `SavingsTransaction`). There is no immutable, single-source-of-truth general financial ledger (`FinancialLedgerEntry`).
2. **First-Class Payment Void / Split-Tender Inability:** Sales only support a single, scalar `paymentMethod` and `amountPaid` column on the `Sale` row. If a customer pays GH₵500 in Cash and GH₵500 via Mobile Money, the system has no structural way to record split payment methods without data distortion.
3. **Implicit Cost Recovery & 50/30/20 vs Four-Bucket Misalignment:** The profit engine uses an in-memory cost-recovery algorithm (`calculateSaleCashRealization`), but the business profit allocation model still reflects a consumer-style 50/30/20 (`SAVINGS`/`NEEDS`/`WANTS`) split rather than the commercial **Four-Bucket Cash Priority Waterfall** (`STOCK_CAPITAL`, `OPERATIONS`, `OWNERS_PAY`, `RESERVE_AND_GROWTH`).
4. **Landed Costs Counted Twice or Left at Header:** `Batch.additionalCosts` (customs/freight) is tracked at the batch header and is not apportioned into `BatchItem.unitCost`. If a user also logs a shipping expense under `Expense` (`category: "RESTOCKING"`), shipping costs are counted twice in net profit calculations.

This blueprint provides the complete forensic map of the current financial system, details the proposed schemas for `FinancialLedgerEntry`, `SalePayment`, and `ExpenseEditHistory`, outlines disposable PostgreSQL integration testing, and identifies the exact business policies requiring Product Owner sign-off before coding begins.

---

## 1. VERIFIED GIT BASELINE & ISOLATION STATE

| Dimension | Audit Observation | Verified State |
| :--- | :--- | :---: |
| **Local Workspace** | `D:\Projects\Avencia Project` | `phase-2a-stabilization` (`f7adf5c`) |
| **Integration Worktree** | `D:\Projects\Avencia Project\.tmp\phase-2a-main-integration` | `main` (`93f7a0b`) |
| **GitHub Remote** | `https://github.com/FOLISOLOMON/Avencialuxury.git` | `origin/main` synchronized at `93f7a0b` |
| **Phase 2A Integrated Commit** | `93f7a0b66267fccc434745c6f0d7b54e69bd14d3` | `VERIFIED` |
| **Working Tree Safety** | Clean in worktree; preserved workspace documentation intact | `VERIFIED` |
| **Schema Changes in Audit** | Exactly 0 schema modifications, 0 database writes, 0 remote pushes | `VERIFIED` |

---

## 2. EXISTING FINANCIAL ARCHITECTURE & SOURCE-OF-TRUTH MAP

In the current codebase, there is no single ledger table. Financial numbers are synthesized dynamically across seven separate database entities:

```mermaid
flowchart TD
    subgraph Current_Database_Models
        S["Sale (amountPaid, totalCost, grossProfit, balanceDue)"]
        DP["DebtPayment (amount, allocationBreakdown, notes)"]
        E["Expense (amount, category, batchId, notes)"]
        BD["BankDeposit (amount, depositDate)"]
        DA["DepositAllocation (amount, collectionType, collectionId)"]
        PA["ProfitAllocation (amount, type: SAVINGS/NEEDS/WANTS)"]
        ST["SavingsTransaction (amount, type: DEPOSIT/WITHDRAWAL)"]
    end

    subgraph Service_Calculations
        C_REP["collections.ts (extractCollectionItems)"]
        F_REP["financial.ts (calculateCashBackedSummary)"]
        D_REP["debt.ts (recordDebtPayment / reverseDebtPayment)"]
    end

    S --> C_REP
    DP --> C_REP
    BD --> C_REP
    DA --> C_REP

    S --> F_REP
    E --> F_REP
    PA --> F_REP

    DP --> D_REP
    S --> D_REP
```

### Forensic Source-of-Truth Table

| Financial Metric | Apparent Source of Truth | Underlying Mechanism & Calculation Engine | Forensic Integrity Evaluation |
| :--- | :--- | :--- | :--- |
| **Gross Point-of-Sale Inflow** | `Sale.amountPaid` | Recorded at checkout. Single scalar value on `Sale`. | **High Risk:** Lacks independent payment receipt rows; cannot support split payment methods. |
| **Subsequent Debt Collections** | `DebtPayment.amount` | FIFO allocation across customer's oldest unpaid sales via `recordDebtPayment()`. | **Medium Risk:** Reversals mutate `amount` to `0` and store rollback metadata in JSON notes. |
| **Total Realized Cash Collected** | Synthesized in `collections.ts` & `financial.ts` | `extractCollectionItems()`: initial sale collections (`Sale.amountPaid - sum(DebtPayments)`) + valid `DebtPayment` rows. | **Complex:** Recomputed dynamically by scanning all historical sales and payments. |
| **Cost of Goods Sold (COGS)** | `SaleItem.cost` / `Sale.totalCost` | Evaluated at checkout via `allocateStockFIFO()`. Sum of `BatchItem.unitCost * quantity`. | **Sound:** FIFO batch deduction is strict and deterministic. Excludes batch landed overhead. |
| **Batch Landed Investment** | `Batch.totalInvestment` | `Batch.purchaseCost + Batch.additionalCosts`. | **Orphaned:** `additionalCosts` sits on the batch header and is never amortized into unit COGS. |
| **Operating Expenses** | `Expense.amount` | Aggregated via `prisma.expense.aggregate({ _sum: { amount } })`. | **Vulnerable:** Lacks payment status (Paid vs Accrued/Unpaid); voided rows set to 0. |
| **Bank Deposits** | `BankDeposit.amount` | Recorded by owner; allocated to prior collections via `DepositAllocation`. | **Sound:** Implements strict oldest-first FIFO collection matching with over-allocation blocks. |
| **Realized Net Profit** | In-Memory Calculation (`financial.ts`) | `calculateCashBackedSummary()`: Cash recovered first pays back COGS; excess cash is net profit minus expenses. | **Sound Math, Fragile Substrate:** Dynamically assembled from sales table rather than a balanced cash ledger. |
| **Profit Allocations** | `ProfitAllocation.amount` | 3 buckets (`SAVINGS`, `NEEDS`, `WANTS`). | **Outdated:** 50/30/20 model does not align with commercial 4-bucket business priorities. |
| **Available Cash Balance** | None (Dynamic) | Approximated by subtracting expenses and deposits from collected cash. | **CRITICAL GAP:** No cash-on-hand ledger account exists. |

---

## 3. CURRENT FINANCIAL WORKFLOWS & EXECUTION TRACES

### 3.1 Point of Sale & Checkout (`src/lib/services/sales.ts`)
1. User submits sale with `items`, `paymentMethod`, `amountPaid`, and optional `discount`.
2. `createSale()` opens a Prisma transaction (`$transaction`, 20s timeout).
3. Concurrency lock acquired via PostgreSQL advisory lock: `pg_advisory_xact_lock(hashtext('sale_idemp:...'))`.
4. FIFO inventory engine (`allocateStockFIFO`) deducts stock from active batches oldest-first, populating `SaleItem` rows with `unitPrice`, `unitCost`, `revenue`, `cost`, and `profit`.
5. Aggregate totals computed:
   - `subtotal = sum(SaleItem.revenue)`
   - `totalAmount = subtotal - discount`
   - `totalCost = sum(SaleItem.cost)`
   - `grossProfit = totalAmount - totalCost`
   - `balanceDue = max(0, totalAmount - amountPaid)`
6. `paymentStatus` derived: `PAID` (`balanceDue === 0`), `PARTIAL` (`amountPaid > 0 && balanceDue > 0`), or `UNPAID` (`amountPaid === 0`).
7. Inventory decremented on `BatchItem.quantityRemaining`; `InventoryTransaction` rows logged with `type: "SALE"`.
8. **Architectural Gap:** Payment details (`paymentMethod`, `amountPaid`) are flattened directly onto the `Sale` row. No distinct `SalePayment` record is created.

### 3.2 Debt Settlement & Allocation (`src/lib/services/debt.ts`)
1. Operator inputs customer payment: `amount`, `paymentMethod`, and optional `saleId`.
2. In transaction, active sales for customer ordered by: specified `saleId` first, then oldest `saleDate` ascending.
3. Payment applied sequentially across `balanceDue`:
   - `Sale.amountPaid = Sale.amountPaid + appliedAmount`
   - `Sale.balanceDue = Sale.totalAmount - Sale.amountPaid`
   - `Sale.paymentStatus = (balanceDue === 0 ? "PAID" : "PARTIAL")`
4. Creates a `DebtPayment` row containing:
   - `amount: Decimal`
   - `allocationBreakdown: Json` (array of `{ saleId, amountApplied, previousBalance, newBalance }`)
   - `idempotencyKey: String? @unique`
5. **Architectural Gap:** While robust, this workflow mutates historical `Sale.amountPaid` fields. A sale's `amountPaid` represents the *cumulative* cash received over time rather than cash collected at the moment of sale.

### 3.3 Debt Reversal (`src/lib/services/debt.ts:419`)
1. Operator requests reversal with a mandatory `reason`.
2. System checks `isDebtPaymentReversed(payment)` and verifies whether payment is already locked in a `DepositAllocation`.
3. In transaction, system parses `allocationBreakdown` JSON and reverses the exact applied amounts on each affected sale:
   - `Sale.amountPaid = Sale.amountPaid - appliedAmount`
   - `Sale.balanceDue = Sale.totalAmount - Sale.amountPaid`
4. Mutates existing `DebtPayment` record: sets `amount = 0`, writes reversal snapshot into `notes`, and flags `allocationBreakdown.reversed = true`.
5. **Architectural Gap:** Modifying a historical row to `amount = 0` is an in-place destructive mutation rather than an appending accounting credit/debit compensating entry.

### 3.4 Expense Recording, Correction, and Voiding (`src/lib/services/expenses.ts`)
1. **Creation:** `createExpense()` writes an `Expense` row (`category`, `amount`, `description`, optional `batchId`).
2. **Correction:** `updateExpense()` updates `amount`, `description`, or `category`, appending an audit string into `notes` and logging to `AuditLog`.
3. **Voiding:** `voidExpense()` sets `amount = 0`, sets `batchId = null`, prepends `[VOIDED]` to `description`, and logs to `AuditLog`.
4. **Architectural Gap:** Zero multi-session structured versioning table (`ExpenseEditHistory`). Historical amounts are preserved only inside concatenated text strings in `notes` and unstructured JSON in `AuditLog`.

### 3.5 Bank Deposits & Weekly Collections (`src/lib/services/collections.ts`)
1. Operator records physical bank deposit (`amount`, `reference`, `depositDate`).
2. Calculation engine `calculateDepositAllocations()` executes oldest-first FIFO matching against all eligible unallocated collections.
3. System inserts `DepositAllocation` rows linking `depositId` to specific `collectionId` (`SALE_INITIAL` or `DEBT_PAYMENT`).
4. Over-allocation is strictly prohibited (`deposit amount <= unallocated pool`).
5. **Architectural Gap:** While mathematical matching is sound, `DepositAllocation` references collections via string IDs (`collectionType`, `collectionId`) without foreign-key constraints to an immutable cash ledger.

### 3.6 Profit Calculation & Allocations (`src/lib/services/profit.ts`)
1. `getFinancialSummary()` aggregates sales, expenses, and allocations.
2. In-memory `calculateCashBackedSummary()` enforces the **Cost Recovery First Rule**:
   - Total Collected Cash is split into two pools:
     a. `costRecovered = min(amountPaid, totalCost)`
     b. `realizedGrossProfit = max(0, amountPaid - totalCost)`
   - `realizedNetProfit = realizedGrossProfit - totalExpenses`
   - `eligibleCashProfit = max(0, realizedNetProfit - totalAllocated)`
3. Operator executes `allocateProfit50_30_20()`:
   - System validates allocation against `eligibleCashProfit`.
   - Inserts 3 `ProfitAllocation` rows: 50% `SAVINGS`, 30% `NEEDS`, 20% `WANTS`.
   - Transfers 50% portion into `SavingsTransaction` with `type: "DEPOSIT"`.
4. **Architectural Gap:** The allocation is an artificial split. It does not separate stock replenishment capital from owner drawings, nor does it guarantee that cash is in a specific bank account.

---

## 4. CONFIRMED DEFECTS, STRUCTURAL GAPS, AND RISKS

### G-01: Inability to Handle Split-Tender Payments (High Risk)
- **Current State:** The `Sale` table has a single column `paymentMethod PaymentMethod`.
- **Defect:** Customers frequently pay using multiple methods (e.g., GH₵300 Cash + GH₵700 Mobile Money). The current schema forces the operator to pick one arbitrary method, corrupting cash-versus-bank reconciliation reports.

### G-02: Destructive In-Place Reversals (Accounting Violation)
- **Current State:** Reversing a debt payment or voiding an expense sets `amount = 0`.
- **Defect:** Under formal accounting standards (GAAP/IFRS), financial records must be immutable. Setting historical amounts to 0 alters historical database row values. Financial reversals must occur via offsetting debit/credit entries.

### G-03: Double-Counting Risk for Landed Batch Costs
- **Current State:** `Batch` has `additionalCosts Decimal` (for customs, clearing, shipping). At the same time, `Expense` has category `RESTOCKING` and allows linking to a `batchId`.
- **Defect:** If an operator enters GH₵2,000 shipping in `Batch.additionalCosts` AND logs a GH₵2,000 restocking expense in `Expense`, the system counts the expense in `totalExpenses` while `totalInvestment` on the batch also reflects GH₵2,000. Landed costs are double-counted against operational cash flow.

### G-04: Lack of Landed Cost Amortization into Unit COGS
- **Current State:** `BatchItem.unitCost` represents strictly the supplier purchase price.
- **Defect:** When a bottle of perfume is purchased for GH₵200 and incurs GH₵50 in landed shipping, `BatchItem.unitCost` remains GH₵200. When sold for GH₵350, gross profit is reported as GH₵150 instead of true landed gross profit of GH₵100. Gross profit is systematically overstated.

### G-05: Absence of Structured Expense History
- **Current State:** Multi-edit history is concatenated into `Expense.notes` strings.
- **Defect:** Querying previous expense amounts requires regex parsing of notes text. There is no relational table to track who changed what, when, and previous values across multiple edit iterations.

### G-06: Outdated 50/30/20 Allocation vs Commercial Four-Bucket Model
- **Current State:** Profit allocation is hardcoded to 50% Savings, 30% Needs, 20% Wants.
- **Defect:** A luxury retail enterprise requires strict working capital protection:
  1. **Bucket 1: Stock Capital Recovery** (Protected wholesale cost to restock inventory)
  2. **Bucket 2: Operating Expenses & Overhead** (Rent, utilities, staff salaries, packaging)
  3. **Bucket 3: Owner Pay / Dividends** (Discretionary owner distributions)
  4. **Bucket 4: Reserve & Business Expansion** (Tax buffer, rainy day fund, emergency liquidity)

### G-07: Unchecked Cash Balance vs Physical Account Realities
- **Current State:** System tracks "eligible profit" mathematically without knowing which bank/momo accounts hold the cash.
- **Defect:** A business can appear to have GH₵50,000 in eligible profit on paper while physical cash is locked in uncleared receivables or unbanked cash drawers.

---

## 5. PROPOSED FINANCIAL ARCHITECTURE BLUEPRINT

To resolve these structural defects without breaking production continuity, Phase 2B introduces three core architectural components:
1. `FinancialLedgerEntry` (Double-entry / balanced transaction ledger)
2. `SalePayment` (First-class payment entity supporting split tenders)
3. `ExpenseEditHistory` (Immutable audit versioning entity)

```mermaid
erDiagram
    Business ||--o{ FinancialLedgerEntry : owns
    Business ||--o{ SalePayment : receives
    Business ||--o{ ExpenseEditHistory : audits

    Sale ||--o{ SalePayment : splits_into
    Sale ||--o{ FinancialLedgerEntry : posts_to
    SalePayment ||--o{ FinancialLedgerEntry : posts_to
    DebtPayment ||--o{ FinancialLedgerEntry : posts_to
    Expense ||--o{ FinancialLedgerEntry : posts_to
    BankDeposit ||--o{ FinancialLedgerEntry : posts_to

    Expense ||--o{ ExpenseEditHistory : tracks_versions
    User ||--o{ ExpenseEditHistory : edits
```

---

## 6. PROPOSED COMPONENT DESIGNS & SCHEMAS

### 6.1 Component A: `FinancialLedgerEntry`
An append-only, immutable financial transaction ledger. Every cash movement, receivable creation, cost recognition, and expense posting creates balancing debit and credit entries.

#### Proposed Prisma Model
```prisma
enum LedgerAccountType {
  ASSET_CASH_DRAWER       // Physical store cash
  ASSET_MOMO              // Mobile Money wallet balance
  ASSET_BANK              // Commercial bank account
  ASSET_ACCOUNTS_RECEIVABLE // Customer debt outstanding
  ASSET_INVENTORY         // Capital tied up in physical stock
  LIABILITY_CUSTOMER_CREDIT // Overpayments / customer advances
  EQUITY_STOCK_CAPITAL    // Recovered stock capital reserve
  EQUITY_OWNERS_CAPITAL   // Owner equity and retained earnings
  EQUITY_RESERVE_GROWTH   // Long-term contingency reserve
  REVENUE_SALES           // Gross revenue from merchandise sales
  EXPENSE_COGS            // Cost of Goods Sold recognized on sale
  EXPENSE_OPERATING       // Rent, packaging, marketing, transport
  EXPENSE_LANDED_SHIPPING // Freight, customs, and clearing
  DRAWING_OWNER_PAY       // Direct owner withdrawals / distributions
}

enum LedgerEntryType {
  DEBIT
  CREDIT
}

model FinancialLedgerEntry {
  id              String            @id @default(cuid())
  businessId      String
  business        Business          @relation(fields: [businessId], references: [id], onDelete: Cascade)
  transactionId   String            // UUID grouping balanced debits and credits
  entryDate       DateTime          @default(now())
  account         LedgerAccountType
  entryType       LedgerEntryType
  amount          Decimal           @db.Decimal(12, 2)
  
  // Entity Linkages (polymorphic traceability)
  saleId          String?
  sale            Sale?             @relation(fields: [saleId], references: [id], onDelete: SetNull)
  salePaymentId   String?
  salePayment     SalePayment?      @relation(fields: [salePaymentId], references: [id], onDelete: SetNull)
  debtPaymentId   String?
  debtPayment     DebtPayment?      @relation(fields: [debtPaymentId], references: [id], onDelete: SetNull)
  expenseId       String?
  expense         Expense?          @relation(fields: [expenseId], references: [id], onDelete: SetNull)
  bankDepositId   String?
  bankDeposit     BankDeposit?      @relation(fields: [bankDepositId], references: [id], onDelete: SetNull)

  reference       String?           // External receipt / cheque / MoMo ref
  description     String
  isReversal      Boolean           @default(false)
  reversesEntryId String?           @unique
  reversesEntry   FinancialLedgerEntry? @relation("LedgerReversals", fields: [reversesEntryId], references: [id])
  reversedBy      FinancialLedgerEntry? @relation("LedgerReversals")
  
  idempotencyKey  String?           @unique
  createdById     String?
  createdBy       User?             @relation(fields: [createdById], references: [id], onDelete: SetNull)
  createdAt       DateTime          @default(now())

  @@index([businessId, entryDate])
  @@index([businessId, account])
  @@index([transactionId])
  @@index([saleId])
  @@index([expenseId])
}
```

#### Invariants & Guarantees
1. **Transaction Balance Rule:** For every `transactionId`, `sum(DEBIT) === sum(CREDIT)`.
2. **Immutability:** No `UPDATE` or `DELETE` operations permitted on `FinancialLedgerEntry`. Corrections must post equal and opposite offsetting entries flagged with `isReversal: true`.
3. **Idempotency:** Guaranteed by unique constraint on `idempotencyKey`.

---

### 6.2 Component B: `SalePayment` (Split-Tender Payment Architecture)
Decouples payment collection from the `Sale` header row, allowing multiple payment methods, partial deposits, and exact payment timing.

#### Proposed Prisma Model
```prisma
enum PaymentTransactionType {
  PAYMENT           // Standard customer tender
  REFUND            // Return of funds to customer
  REVERSAL          // Administrative correction of erroneous payment
  ADJUSTMENT        // Currency or tender adjustment
}

model SalePayment {
  id              String                 @id @default(cuid())
  businessId      String
  business        Business               @relation(fields: [businessId], references: [id], onDelete: Cascade)
  saleId          String
  sale            Sale                   @relation(fields: [saleId], references: [id], onDelete: Cascade)
  amount          Decimal                @db.Decimal(12, 2)
  paymentMethod   PaymentMethod
  type            PaymentTransactionType @default(PAYMENT)
  paymentDate     DateTime               @default(now())
  
  // Specific tender metadata
  transactionRef  String?                // MoMo transaction ID / POS auth code
  notes           String?
  idempotencyKey  String?                @unique
  
  // Status and Reconciliation
  isReversed      Boolean                @default(false)
  reversalReason  String?
  reversedAt      DateTime?
  reversedById    String?

  collectedById   String?
  collectedBy     User?                  @relation(fields: [collectedById], references: [id], onDelete: SetNull)
  createdAt       DateTime               @default(now())
  updatedAt       DateTime               @updatedAt

  ledgerEntries   FinancialLedgerEntry[]

  @@index([businessId, paymentDate])
  @@index([saleId])
  @@index([paymentMethod])
}
```

#### Split-Tender Flow Example
Customer purchases perfume totaling **GH₵1,000**:
- Tender 1: `SalePayment` (GH₵400, `CASH`, `type: PAYMENT`)
- Tender 2: `SalePayment` (GH₵600, `MOBILE_MONEY`, `transactionRef: "MTN-98412"`)
- `Sale.amountPaid = 1000`, `Sale.balanceDue = 0`, `Sale.paymentStatus = PAID`.
- `FinancialLedgerEntry` creates two distinct debit entries:
  - Debit `ASSET_CASH_DRAWER`: GH₵400
  - Debit `ASSET_MOMO`: GH₵600
  - Credit `REVENUE_SALES`: GH₵1,000

---

### 6.3 Component C: `ExpenseEditHistory` (Auditable Expense Versioning)
Provides first-class, relational multi-session edit tracking for expenses, eliminating regex parsing of notes strings.

#### Proposed Prisma Model
```prisma
model ExpenseEditHistory {
  id              String          @id @default(cuid())
  businessId      String
  business        Business        @relation(fields: [businessId], references: [id], onDelete: Cascade)
  expenseId       String
  expense         Expense         @relation(fields: [expenseId], references: [id], onDelete: Cascade)
  
  // Snapshot Before Change
  previousAmount      Decimal       @db.Decimal(12, 2)
  previousCategory    ExpenseCategory
  previousDescription String
  previousExpenseDate DateTime
  previousBatchId     String?
  
  // Snapshot After Change
  newAmount           Decimal       @db.Decimal(12, 2)
  newCategory         ExpenseCategory
  newDescription      String
  newExpenseDate      DateTime
  newBatchId          String?

  reason              String
  editedById          String?
  editedBy            User?         @relation(fields: [editedById], references: [id], onDelete: SetNull)
  createdAt           DateTime      @default(now())

  @@index([businessId, expenseId])
  @@index([expenseId, createdAt])
}
```

---

## 7. FINANCIAL CORRECTNESS & ACCOUNTING INTEGRITY INVESTIGATION

### 7.1 The Four-Bucket Cash Priority Waterfall
The proposed Phase 2B financial allocation engine replaces 50/30/20 with the Four-Bucket Waterfall:

```mermaid
flowchart TD
    CashInflow["Verified Realized Cash Inflow"] --> B1["Bucket 1: Stock Capital Recovery (Wholesale COGS)"]
    B1 -->|Capital Preserved| B2["Bucket 2: Operating Overhead & Working Expenses"]
    B2 -->|Expenses Covered| NetCash["Realized Net Cash Profit"]
    NetCash --> B3["Bucket 3: Owner Pay / Draws (Pre-agreed Cap)"]
    NetCash --> B4["Bucket 4: Reserve & Expansion Fund"]
```

1. **Bucket 1: Stock Capital Recovery (First Priority):**  
   Whenever cash is collected, the portion representing wholesale cost (`SaleItem.unitCost * quantity`) is ring-fenced into `EQUITY_STOCK_CAPITAL`. This money is legally and operationally restricted from owner withdrawals to guarantee that inventory can be repurchased.
2. **Bucket 2: Operational Overhead (Second Priority):**  
   Operating expenses (packaging, salaries, electricity, delivery) must be satisfied from gross profit before any profit distribution.
3. **Bucket 3: Owner Pay vs. Dividends (Third Priority):**  
   Owner compensation must be tracked via dedicated accounts (`DRAWING_OWNER_PAY`) and never disguised as operational business expenses (`EXPENSE_OPERATING`).
4. **Bucket 4: Reserve & Business Expansion (Final Priority):**  
   Remaining profits accumulate into liquid interest-bearing reserves for customs spikes, currency depreciation, and future branch locations.

### 7.2 Can Allocations Exceed Available Cash?
**Forensic Finding:** Under the current system, `validateProfitAllocation` checks whether `newAllocationAmount <= remainingAllocatable`. However, `remainingAllocatable` is derived from an *accrual/cash-realized formula* that does NOT check actual bank balances. If cash was collected but subsequently spent on unlinked inventory purchases, allocations could technically allocate money that has already left the company's bank accounts.  
**Phase 2B Fix:** `FinancialLedgerEntry` introduces real-time account balance verification:
`Eligible Allocation = min(Unallocated Net Profit, Total Liquid Cash in Assets)`.

### 7.3 Landed Cost Amortization (Apportionment Rule)
**Forensic Finding:** `Batch.additionalCosts` currently sits unallocated on the batch header.  
**Phase 2B Formula:** When a batch is ingested with purchase cost $P$ and additional landed costs $L$, landed cost must be apportioned across items proportionally by purchase value or quantity:
$$\text{Landed Unit Cost}_i = \text{Base Unit Cost}_i \times \left(1 + \frac{L}{P}\right)$$
This ensures that `BatchItem.unitCost` reflects the true landed cost, COGS is accurate, and landed expenses are not double-counted in operational expenses.

---

## 8. MIGRATION & BACKWARD-COMPATIBILITY STRATEGY

To execute Phase 2B safely without downtime or breaking historical data:

### Phase 1: Additive Schema Evolution (Zero Breaking Changes)
- Deploy new models (`FinancialLedgerEntry`, `SalePayment`, `ExpenseEditHistory`) with nullable relations to legacy models.
- Existing queries to `Sale.paymentMethod` and `Sale.amountPaid` continue to work unchanged.

### Phase 2: Historical Backfill Migration Script (`execution/backfill_financial_ledger.ts`)
- **Backfill `SalePayment`:** For every historical `Sale` where `amountPaid > 0`, generate a baseline `SalePayment` record with `paymentDate = saleDate` and `paymentMethod = sale.paymentMethod`.
- **Backfill `ExpenseEditHistory`:** Parse existing `Expense.notes` containing `[CORRECTED ...]` tags and populate historical `ExpenseEditHistory` rows.
- **Backfill `FinancialLedgerEntry`:** Generate synthetic, balanced double-entry ledger transactions for all historical sales, expenses, and bank deposits to establish an opening ledger balance.

### Phase 3: Dual-Write Application Layer
- Service layer (`sales.ts`, `debt.ts`, `expenses.ts`) writes to both the legacy columns and the new ledger tables concurrently.

### Phase 4: Final Cutover to Ledger Authority
- Update reporting APIs (`getFinancialSummary`, `getWeeklyCollectionsReport`) to read directly from `FinancialLedgerEntry`.

---

## 9. DISPOSABLE POSTGRESQL TESTING STRATEGY

Currently, all 18 Phase 2A tests in `tests/phase_2a_conditional_remediation.test.mjs` run against mock in-memory adapters because the local environment lacks a disposable integration database. Phase 2B requires a dedicated test database to verify complex SQL transactions and concurrency locks.

### 9.1 Test Infrastructure Setup
- Utilize **Neon Branching** to create an instant, disposable copy of the production database for CI/testing:
  ```bash
  neon branches create --project-id fancy-brook-57676485 --name "ci-test-phase2b"
  ```
- Or spin up a local PostgreSQL Docker container running on port 5433:
  ```bash
  docker run --name avencia-test-db -e POSTGRES_PASSWORD=postgres -p 5433:5432 -d postgres:18-alpine
  ```

### 9.2 Mandatory Phase 2B Test Suites

| Suite ID | Test Scenario | Verification Objective |
| :--- | :--- | :--- |
| **TEST-01** | **Concurrent Split-Tender Checkout** | Two requests hitting POS for the same stock simultaneously with split Cash/MoMo tenders. Verifies FIFO lock and payment creation. |
| **TEST-02** | **Duplicate Payment Request Idempotency** | Replaying identical `idempotencyKey` on `SalePayment` and `DebtPayment` within a 10ms window returns original receipt without duplicate ledger postings. |
| **TEST-03** | **Multi-Sale Debt Settlement & Atomic Reversal** | Paying GH₵1,500 across 3 partial sales, then reversing the payment. Verifies all 3 sales revert balances and ledger logs offsetting entries. |
| **TEST-04** | **Multi-Session Expense Correction History** | Editing an expense 3 consecutive times. Verifies `ExpenseEditHistory` preserves all 3 revisions and `FinancialLedgerEntry` remains balanced. |
| **TEST-05** | **Double-Entry Ledger Balance Validation** | SQL invariant assertion: `SELECT transactionId, SUM(CASE WHEN entryType = 'DEBIT' THEN amount ELSE -amount END) FROM FinancialLedgerEntry GROUP BY transactionId HAVING SUM(...) != 0` returns 0 rows. |
| **TEST-06** | **Four-Bucket Waterfall Allocation Limit** | Attempting to allocate profit when cash is depleted by inventory restocking throws `InsufficientLiquidCashError`. |
| **TEST-07** | **Landed Cost Unit Amortization Math** | Creating a batch with GH₵500 shipping verifies `BatchItem.unitCost` increases and gross profit reflects landed margin. |
| **TEST-08** | **Partial Transaction Rollback on Failure** | Simulated network crash midway through split-tender creation cleanly aborts inventory deduction and creates 0 ledger rows. |
| **TEST-09** | **Resolution of DEF-06 (Reversed Debt Status)** | Reversing a debt payment on a sale that had an earlier partial payment restores status to `PARTIAL`, not `CREDIT` or `UNPAID`. |
| **TEST-10** | **Resolution of DEF-07 (Positive Adjustment on New Product)**| Ingesting a positive stock adjustment on a product with no historical batches creates a standard baseline batch without throwing. |

---

## 10. BUSINESS DECISIONS REQUIRING PRODUCT OWNER APPROVAL

Before coding begins in Phase 2B, the Product Owner must approve the following 6 business policies:

### Decision 1: Split-Payment Refund Hierarchy
*Question:* When a sale paid via **50% Cash + 50% Mobile Money** is partially refunded, which tender is refunded first?
- **Option A (Recommended):** Pro-rata refund across the original payment methods.
- **Option B:** Customer chooses tender (requires tracking store cash availability).

### Decision 2: Landed Cost Amortization Method
*Question:* How should batch shipping and customs costs (`additionalCosts`) be apportioned across batch items?
- **Option A (Recommended - Value Proportional):** Apportion based on item purchase cost ($$). Higher-value perfumes absorb more shipping cost.
- **Option B (Quantity Proportional):** Apportion equally per unit (e.g. GH₵20 per bottle regardless of perfume retail price).

### Decision 3: Four-Bucket Allocation Percentages
*Question:* What default percentages should govern the Four-Bucket Cash Waterfall?
- **Recommended Baseline:**
  - Bucket 1 (Stock Capital): 100% of Wholesale COGS recovered
  - Bucket 2 (Operations & Tax Buffer): 40% of Realized Net Profit
  - Bucket 3 (Owner Pay / Drawings): 35% of Realized Net Profit
  - Bucket 4 (Reserve & Business Expansion): 25% of Realized Net Profit

### Decision 4: Handling Existing Historical Data
*Question:* How should legacy sales and expenses be brought into the new ledger?
- **Option A (Recommended):** Run an automated backfill script creating an opening ledger baseline dated to the deployment cutover.
- **Option B:** Full historical reconstruction (replaying all historical transactions from day 1).

### Decision 5: Owner Withdrawals vs Operating Expenses
*Question:* Should the system strictly forbid categorizing owner withdrawals as expenses under `/expenses`?
- **Recommended Policy:** Enforce separation. Create a dedicated `/drawings` or `/owner-distributions` workflow so operational overhead is never skewed by personal owner withdrawals.

### Decision 6: Physical Bank & MoMo Account Mapping
*Question:* Should Avencia track individual physical bank accounts (e.g. CalBank Account #1, MTN MoMo Merchant Wallet #1, Cash Drawer)?
- **Recommended Policy:** Yes. Mapping payments to specific accounts is essential for true reconciliation between Avencia reports and bank statements.

---

## 11. RECOMMENDED IMPLEMENTATION STAGES & DEPENDENCIES

Phase 2B should be executed across 5 disciplined sub-milestones:

```mermaid
flowchart LR
    S1["Phase 2B.1: Schema & Models"] --> S2["Phase 2B.2: SalePayment & Split POS"]
    S2 --> S3["Phase 2B.3: Landed Cost & COGS"]
    S3 --> S4["Phase 2B.4: Four-Bucket Ledger"]
    S4 --> S5["Phase 2B.5: UI & Reports Cutover"]
```

1. **Phase 2B.1 — Database Schema & Data Models:**
   - Migrate `FinancialLedgerEntry`, `SalePayment`, and `ExpenseEditHistory` via Prisma migration on a disposable Neon branch.
   - Implement DEF-06 and DEF-07 cleanup items.
2. **Phase 2B.2 — Split-Tender Sale & First-Class Payments:**
   - Implement `SalePayment` service.
   - Update Mobile POS and Desktop POS UI to accept multiple payment tenders per transaction.
3. **Phase 2B.3 — Landed Cost Amortization Engine:**
   - Update `createBatch()` and `BatchItem` ingestion to amortize `additionalCosts` into unit COGS.
   - Block or quarantine duplicate shipping entries in `Expense`.
4. **Phase 2B.4 — Financial Ledger & Four-Bucket Allocation Service:**
   - Build double-entry posting engine.
   - Replace 50/30/20 with the Four-Bucket Cash Waterfall (`STOCK_CAPITAL`, `OPERATIONS`, `OWNERS_PAY`, `RESERVE_AND_GROWTH`).
5. **Phase 2B.5 — Reporting Migration, Verification & Cutover:**
   - Switch `/profit`, `/reports/collections`, and `/expenses` to consume ledger summaries.
   - Execute disposable PostgreSQL regression test suite.

---

## 12. EXPLICIT RISKS TO HISTORICAL DATA & EXISTING CUSTOMERS

1. **Historical Margin Discrepancy Risk:**
   Retroactively amortizing landed costs into historical batches would change historical gross profit figures reported in previous months.  
   *Mitigation:* Apply landed cost amortization strictly to batches ingested *after* Phase 2B cutover; preserve historical batch unit costs as locked legacy records.
2. **Customer Balance Integrity During Migration:**
   Backfilling `SalePayment` rows must not alter customer `balanceDue` or trigger unintended debt reminder notifications.  
   *Mitigation:* Run migration with automation notification engines silenced (`deps.emitFn = noop`).
3. **Legacy Debt Payment Reversals:**
   Historical debt payments that were already reversed (where `amount = 0` and notes contain `[REVERSED]`) must be recognized properly by the backfill script and excluded from active ledger balances.

---

## 13. AUDIT SIGN-OFF

- **Independent Auditor:** Senior Financial Systems Architect & Principal Backend Engineer
- **Audit Methodology:** Static Code Analysis, PostgreSQL AST Schema Tracing, Algorithmic Financial Modeling
- **Workspace State:** Fully preserved, 100% clean, no production commits, no database writes.

**The codebase is structurally stable and ready for Phase 2B upon executive review and approval of the Section 10 business decisions.**
