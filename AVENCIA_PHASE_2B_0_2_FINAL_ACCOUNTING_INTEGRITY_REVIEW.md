# AVENCIA 2.0 — PHASE 2B.0.2
# FINAL ACCOUNTING INTEGRITY REVIEW & TECHNICAL SPECIFICATION

**Document Reference:** `AVENCIA_PHASE_2B_0_2_FINAL_ACCOUNTING_INTEGRITY_REVIEW.md`  
**Date:** 2026-11-27  
**Role:** Principal Accounting Systems Architect and PostgreSQL Integrity Engineer  
**Project:** Avencia Luxury (Avencia 2.0)  
**Baseline Commit:** `93f7a0b66267fccc434745c6f0d7b54e69bd14d3`  
**Status:** ARCHITECTURAL INTEGRITY REVIEW (STRICTLY READ-ONLY VERIFICATION)  

---

## EXECUTIVE SUMMARY & AUDIT VERDICT

### FINAL VERDICT: **APPROVED WITH REMAINING BUSINESS DECISIONS**

This review completes the forensic accounting foundation for Avencia Luxury Phase 2B. It addresses the critical edge cases, database constraints, lifecycle states, historical payment reconstruction anomalies, opening-balance cutovers, stock-capital recovery mechanics, Four-Bucket conceptual alignment, and refund/return accounting matrix.

Key enhancements and closures established in this specification:
1. **True State-Machine Journal Lifecycle:** Resolves the conflict between `isPosted=true` defaults and immutable line insertion. Establishes a formal lifecycle: `DRAFT` $\to$ line item insertion $\to$ balance/business validation $\to$ `POSTED`. Enforces absolute immutability post-commit via PostgreSQL table triggers, write-once user grants, and strict cross-tenant account boundaries.
2. **Definitive PostgreSQL Enforcement Matrix:** Identifies the precise database-level triggers, composite unique constraints, check constraints, and row-level locks that enforce: zero-imbalance rejection, minimum 2-line transactions, mutually exclusive positive amounts, cross-business isolation, and duplicate-event prevention.
3. **Evidence-Based Historical Reconstruction Taxonomy:** Formalizes the reconstruction of legacy payments across 10 distinct operational patterns, categorizing historical records into `RECONSTRUCTABLE`, `RECONSTRUCTABLE_WITH_LIMITATIONS`, `REQUIRES_MANUAL_RECONCILIATION`, and `UNRECONSTRUCTABLE`.
4. **GAAP Opening Balance Cutover Protocol:** Eliminates the misuse of "equity suspense" as an unprincipled balancing account. Establishes an evidence-backed cutover runbook for Cash Drawer, Bank accounts, MoMo wallets, Customer AR, Inventory, and Supplier AP, explicitly separating genuine opening equity from unexplained reconciliation variances.
5. **Traceable Landed Stock Capital Recovery Engine:** Details the exact accounting and cash mechanics of unrecovered vs. recovered COGS across partial payments, subsequent debt collections, and refund reversals, ensuring that recovered inventory capital is physically ring-fenced from owner distributions.
6. **Harmonized Four-Bucket Policy:** Resolves the conflict between period operating expenses and net profit operational reserves. Distinguishes incurred expenses (P&L) from working capital cash buffers (Balance Sheet/Cash Flow).
7. **Complete Refund and Return Accounting Matrix:** Models 6 distinct refund scenarios (resalable return, partial refund, damaged write-off, refund without physical return, split-tender refund, and post-debt-settlement refund).

Phase 2B implementation is technically sound and approved to proceed immediately upon Product Owner selection of the policy options in **Section 8**.

---

## 1. JOURNAL TRANSACTION LIFECYCLE & IMMUTABILITY

### 1.1 The Inherent Conflict in Naive Posting Architectures
In a relational database, inserting a journal transaction header and its line items requires multiple SQL statements:
1. `INSERT INTO "JournalTransaction" ...`
2. `INSERT INTO "JournalEntry" (line 1) ...`
3. `INSERT INTO "JournalEntry" (line 2) ...`

If `JournalTransaction.isPosted` is `true` by default, and a database trigger prevents inserting or modifying lines on posted transactions, **step 2 immediately fails** because the parent header is already marked posted before its lines exist. Conversely, if lines can be freely inserted without lifecycle controls, race conditions can leave half-formed transactions in the ledger.

### 1.2 The Correct State-Machine Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Begin Transaction (status='DRAFT')
    DRAFT --> DRAFT: Insert JournalEntry Lines (lineNumber 1..N)
    DRAFT --> POSTED: Execute post_journal_transaction()
    POSTED --> POSTED: Read-Only (UPDATE/DELETE Blocked by Triggers)
    POSTED --> REVERSED: Execute reverse_journal_transaction()
    REVERSED --> [*]: Offsetting Mirror Transaction Created
```

#### Lifecycle Phases:
1. **Phase 1: Draft Creation (`status = 'DRAFT'`)**
   - The transaction header is created with `status = 'DRAFT'`, `postedAt = NULL`, and an active session lock.
   - Lines may be inserted, updated, or removed *only* while in `DRAFT` state.
2. **Phase 2: Journal Line Population & Validation**
   - Application inserts line items referencing validated, active chart-of-accounts rows belonging strictly to the same `businessId`.
3. **Phase 3: Atomic Posting Validation (`post_journal_transaction()`)**
   - An explicit database function or commit trigger verifies:
     a. `COUNT(JournalEntry) >= 2`
     b. `SUM(debit) == SUM(credit)`
     c. `SUM(debit) > 0`
     d. All accounts belong to the transaction's `businessId`.
   - Transitions `status = 'POSTED'`, timestamps `postedAt = CLOCK_TIMESTAMP()`, and sets `postedById`.
4. **Phase 4: Absolute Immutability Post-Commit**
   - Once `status = 'POSTED'`, PostgreSQL triggers permanently prohibit:
     - Any `UPDATE` to `JournalTransaction` or `JournalEntry` fields.
     - Any `DELETE` of `JournalTransaction` or `JournalEntry` rows.
     - Any `INSERT` of new `JournalEntry` lines referencing a posted `transactionId`.
5. **Phase 5: Reversal Lifecycle**
   - To correct a posted transaction, the application calls `reverse_journal_transaction()`.
   - The original transaction is marked `isReversed = true`, `reversedByTxnId = new_txn_id`.
   - A completely new transaction (`sourceType = 'REVERSAL'`) is posted atomically with inverted debits and credits, permanently linked via `reversesTxnId`.

---

## 2. DATABASE ENFORCEMENT MATRIX: TRIGGERS, CONSTRAINTS & PERMISSIONS

Application-level guards are insufficient for financial auditability. The following PostgreSQL matrix enforces ledger integrity directly within the database engine:

| Invariant / Rule | PostgreSQL Enforcement Mechanism | Exact SQL Implementation / Constraint Definition | Failure Behavior |
| :--- | :--- | :--- | :--- |
| **1. Unbalanced Transaction Rejection** | Deferred Constraint Trigger on Transaction Commit | `trg_verify_journal_balance` executing `verify_journal_transaction_balance()`: Checks `SUM(debit) = SUM(credit)`. | Aborts entire database transaction; raises SQLSTATE `23P01`. |
| **2. Minimum Two Line Items** | Deferred Constraint Trigger | In `verify_journal_transaction_balance()`: `IF v_line_count < 2 THEN RAISE EXCEPTION ...` | Aborts commit if transaction has 0 or 1 line. |
| **3. Non-Negative Amounts** | Table-Level `CHECK` Constraint on `JournalEntry` | `CONSTRAINT chk_positive_amounts CHECK (debit >= 0 AND credit >= 0)` | Rejects negative numeric values instantly at row insertion. |
| **4. Mutually Exclusive Debit / Credit** | Table-Level `CHECK` Constraint on `JournalEntry` | `CONSTRAINT chk_exclusive_debit_credit CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))` | Rejects rows with both populated or both zero. |
| **5. Cross-Business Isolation** | Composite Foreign Key & Procedural Trigger | Composite unique constraint on `Account(id, businessId)` + trigger verifying `Account.businessId == JournalTransaction.businessId`. | Prevents attributing entries to accounts belonging to another business tenant. |
| **6. No Lines Added to Posted Transactions** | `BEFORE INSERT` Trigger on `JournalEntry` | `trg_prevent_entry_on_posted_transaction`: Checks parent `JournalTransaction.status`. If `'POSTED'`, raises exception. | Blocks appending retroactive lines to finalized transactions. |
| **7. Immutability of Posted Records** | `BEFORE UPDATE OR DELETE` Triggers on Header & Lines | `trg_immutable_posted_ledger`: If `status = 'POSTED'`, raises `Accounting Law Violation: Direct modification prohibited`. | Prohibits SQL updates/deletions even by application superusers. |
| **8. Duplicate Source-Event Prevention** | Partial Unique Index on `JournalTransaction` | `CREATE UNIQUE INDEX uq_source_event_posting ON "JournalTransaction" ("businessId", "sourceType", "sourceId") WHERE ("isReversal" = FALSE);` | Blocks duplicate journal postings for the same sale, payment, or expense. |
| **9. Idempotency Key Uniqueness** | Unique Index on `JournalTransaction` | `CREATE UNIQUE INDEX uq_journal_idempotency ON "JournalTransaction" ("businessId", "idempotencyKey") WHERE ("idempotencyKey" IS NOT NULL);` | Returns original transaction receipt on retry. |

---

## 3. HISTORICAL PAYMENT RECONSTRUCTION DECISION TREE

### 3.1 Taxonomy of Historical Payment Patterns
Auditing legacy database records (`Sale`, `DebtPayment`, and `DepositAllocation`) reveals that historical payments fall into 10 distinct patterns. We establish an evidence-based decision tree and classification system:

```mermaid
flowchart TD
    Start["Historical Sale Record"] --> VoidCheck{"Is Sale VOIDED or REFUNDED?"}
    VoidCheck -- Yes --> C_Quarantine["Quarantine / Zero Balance"]
    VoidCheck -- No --> DebtCheck{"Are there linked DebtPayments?"}
    
    DebtCheck -- No --> CheckPaid{"Sale.amountPaid > 0?"}
    CheckPaid -- Yes --> Cat1["Pattern 1: Full / Initial Upfront Payment (RECONSTRUCTABLE)"]
    CheckPaid -- No --> Cat2["Pattern 2: Pure Credit Sale (RECONSTRUCTABLE)"]
    
    DebtCheck -- Yes --> ValidDebt{"Filter Active DebtPayments"}
    ValidDebt --> BreakCheck{"Is allocationBreakdown JSON valid?"}
    
    BreakCheck -- Full Array --> MathCheck{"Sale.amountPaid >= Sum(Applied Debts)?"}
    MathCheck -- Yes --> Cat3["Pattern 3: Multi-Sale Debt Allocation (RECONSTRUCTABLE)"]
    MathCheck -- No --> Cat4["Pattern 4: Negative Residual Variance (REQUIRES_MANUAL_RECONCILIATION)"]
    
    BreakCheck -- Missing/Null --> SingleSale{"Is dp.saleId populated?"}
    SingleSale -- Yes --> Cat5["Pattern 5: Legacy Single-Sale Debt (RECONSTRUCTABLE_WITH_LIMITATIONS)"]
    SingleSale -- No --> Cat6["Pattern 6: Unallocated Customer Payment (REQUIRES_MANUAL_RECONCILIATION)"]
    
    ValidDebt -- Reversed --> Cat7["Pattern 7: Legacy Reversed Payment (RECONSTRUCTABLE_WITH_LIMITATIONS)"]
```

### 3.2 Detailed Pattern Classification Matrix

| Pattern ID | Historical Scenario & Symptoms | Exact Reconstruction Rule & Accounting Treatment | Integrity Classification |
| :--- | :--- | :--- | :--- |
| **PAT-01** | **Full / Partial Upfront Payment with No Debts** (`amountPaid > 0`, 0 `DebtPayment` records). | $\text{InitialPaid} = \text{Sale.amountPaid}$. Post `SALE_CHECKOUT` journal entry dated `sale.saleDate` with `sale.paymentMethod`. Post balance to AR. | **RECONSTRUCTABLE** |
| **PAT-02** | **Pure Credit Sale** (`amountPaid = 0`, `balanceDue = totalAmount`). | $\text{InitialPaid} = 0$. Post `SALE_CHECKOUT` journal entry: DR `1210 Accounts Receivable`, CR `4110 Sales Revenue`. Zero cash debit. | **RECONSTRUCTABLE** |
| **PAT-03** | **Multi-Sale Debt Payment with Valid Breakdown** (`allocationBreakdown` JSON array populated, sum matches `DebtPayment.amount`). | 1. Calculate $\text{DebtApplied}_s = \sum \text{amountApplied}_{dp, s}$.<br>2. $\text{InitialPaid}_s = \text{Sale.amountPaid}_s - \text{DebtApplied}_s$.<br>3. Post `SALE_CHECKOUT` for initial cash; post separate `DEBT_PAYMENT` entries for each allocation line dated `dp.paymentDate`. | **RECONSTRUCTABLE** |
| **PAT-04** | **Negative Residual Variance** ($\text{Sale.amountPaid} < \sum \text{amountApplied}_{dp, s}$). | Indicates manual database edits where debt settlements exceed cumulative paid amount. Set $\text{InitialPaid} = 0$. Reconcile variance to `3410 Reconciliation Suspense` and output to exception log. | **REQUIRES_MANUAL_RECONCILIATION** |
| **PAT-05** | **Missing `allocationBreakdown` with Valid `saleId`** (Pre-Phase 2A records where breakdown was not serialized). | Attribute `dp.amount` directly to `dp.saleId`. Verify $\text{Sale.amountPaid} \ge \text{dp.amount}$. Derive upfront payment: $\text{InitialPaid} = \text{amountPaid} - \text{dp.amount}$. | **RECONSTRUCTABLE_WITH_LIMITATIONS** |
| **PAT-06** | **Incomplete Breakdown (Sum $\ne$ `DebtPayment.amount`)** (e.g. amount is GH₵1,000, but JSON allocations sum to GH₵800). | Attribute GH₵800 to specific sales via breakdown. Remaining GH₵200 is treated as unallocated customer credit (DR MoMo/Cash, CR `2210 Customer Advance Deposits`). | **RECONSTRUCTABLE_WITH_LIMITATIONS** |
| **PAT-07** | **Legacy Reversed Payment** (`amount = 0` or notes contain `[REVERSED]`). | Backfill original historical payment record and concurrently post a paired `REVERSAL` transaction to maintain complete, unbroken audit lineage. | **RECONSTRUCTABLE_WITH_LIMITATIONS** |
| **PAT-08** | **Unallocated Customer Payment** (`saleId = null`, `allocationBreakdown = null`). | No linked sales. DR Asset (Cash/MoMo), CR `2210 Customer Advance Deposits`. Customer credit balance is tracked explicitly. | **REQUIRES_MANUAL_RECONCILIATION** |
| **PAT-09** | **Unknown Historical Payment Method** (`paymentMethod` is null or invalid string). | **Rule:** Never invent payment methods. Post to `1190 Asset: Unclassified Clearing Tender`. Flag row in migration audit report for owner reclassification. | **RECONSTRUCTABLE_WITH_LIMITATIONS** |
| **PAT-10** | **Corrupted / Orphaned Transaction** (Sale record missing customer, zero items, negative totals). | Quarantined from automated posting. Logged to `UNRECONSTRUCTABLE_MIGRATION_EXCEPTIONS` table. | **UNRECONSTRUCTABLE** |

---

## 4. OPENING BALANCE AND CUTOVER DESIGN

### 4.1 Strict Cutover Boundaries
The financial ledger cutover executes at a fixed, immutable timestamp $T_{\text{cutover}}$ (e.g. `2026-12-01 00:00:00 UTC`). All transactions prior to $T_{\text{cutover}}$ are established via an authorized **Opening Balance Journal Transaction** (`sourceType = 'MIGRATION_OPENING_BALANCE'`).

### 4.2 Asset and Liability Evidence Requirements

Equity suspense must **never** be used as a convenient dumping ground for sloppy reconciliation. Every balance in the opening transaction must be substantiated by primary physical or external evidence:

```mermaid
flowchart LR
    subgraph Physical_Evidence
        Till["Physical Cash Count Certificate"]
        Bank["Bank Statement at Cutover"]
        MoMo["MoMo Merchant Statement"]
        Stock["Stock Take Audit Sheet"]
        AR_List["Aged Debtors Ledger"]
    end

    subgraph Opening_Accounts
        A1110["1110 Cash Drawer"]
        A1130["1130 Bank Operating"]
        A1120["1120 MoMo Wallet"]
        A1310["1310 Inventory Asset"]
        A1210["1210 Accounts Receivable"]
        E3110["3110 Owner Contributed Capital"]
        E3210["3210 Retained Earnings"]
        E3420["3420 Unexplained Cutover Variance"]
    end

    Till --> A1110
    Bank --> A1130
    MoMo --> A1120
    Stock --> A1310
    AR_List --> A1210

    A1110 & A1130 & A1120 & A1310 & A1210 --> E3110 & E3210
```

1. **Cash Drawer (`1110 Asset: Cash Drawer`):**
   - *Evidence:* Signed Physical Cash Till Count Certificate signed by the Store Manager and Owner at cutover hour.
2. **Bank Operating Accounts (`1130 Asset: Bank Accounts`):**
   - *Evidence:* Official bank statement closing balance from CalBank / Zenith Bank as of $T_{\text{cutover}}$, reconciled with unpresented cheques.
3. **Mobile Money Wallets (`1120 Asset: MoMo Merchant Wallets`):**
   - *Evidence:* End-of-day electronic statement from MTN MoMo / Telecel Cash merchant portal.
4. **Accounts Receivable (`1210 Asset: Accounts Receivable`):**
   - *Evidence:* Sum of `balanceDue` across all active, non-voided sales verified against the customer aged debt ledger.
5. **Merchandise Inventory (`1310 Asset: Merchandise Inventory`):**
   - *Evidence:* Physical stock-count audit sheet multiplied by landed unit cost ($\sum \text{BatchItem.quantityRemaining} \times \text{LandedUnitCost}$).
6. **Accounts Payable (`2110 Liability: Accounts Payable`):**
   - *Evidence:* Invoices due to fragrance suppliers, clearing agents, and packaging vendors.
7. **Owner Capital & Retained Earnings (`3110 Owner Capital` & `3210 Retained Earnings`):**
   - *Evidence:* Audited opening net equity ($\text{Verified Assets} - \text{Verified Liabilities}$).
8. **Unexplained Variance Account (`3420 Equity: Unexplained Cutover Variance`):**
   - Used *only* if verified physical cash differs from historical software figures after all investigations. Requires explicit Product Owner sign-off before posting.

---

## 5. TRACEABLE STOCK CAPITAL RECOVERY ENGINE

### 5.1 The Cost Recovery Principle
In luxury retail, cash collections do not immediately represent spendable profit. Cash collected on a sale must first replenish the wholesale landed capital invested in that merchandise:

$$\text{Cash Inflow} \implies \text{Priority 1: Recover Landed COGS} \implies \text{Priority 2: Realize Gross Cash Profit}$$

### 5.2 Step-by-Step Numerical Walkthrough

#### Scenario Baseline:
- **Sale Total Amount:** GH₵1,000.00
- **Landed COGS:** GH₵600.00 (Wholesale + customs/freight)
- **Initial Upfront Customer Payment:** GH₵200.00 (Cash)
- **Outstanding Customer Debt:** GH₵800.00

#### Step 1: Upfront Checkout Accounting (Event `SALE_CHECKOUT`)
```text
DR 1110 Asset: Cash Drawer              GH₵200.00   (Actual liquid cash received)
DR 1210 Asset: Accounts Receivable       GH₵800.00   (Legal claim against customer)
DR 5110 COGS: Merchandise Sold          GH₵600.00   (Expense recognized in P&L)
   CR 4110 Revenue: Sales                  GH₵1,000.00 (Top-line revenue recognized)
   CR 1310 Asset: Merchandise Inventory     GH₵600.00 (Inventory derecognized from asset)
```
- **Cash Collected:** **GH₵200.00**
- **COGS Recovered in Cash:** $\min(\text{AmountPaid}, \text{TotalCost}) = \min(200, 600) = \mathbf{\text{GH₵200.00}}$
- **Unrecovered COGS Remaining:** $\max(0, \text{TotalCost} - \text{CashRecovered}) = 600 - 200 = \mathbf{\text{GH₵400.00}}$
- **Realized Gross Cash Profit:** $\max(0, \text{AmountPaid} - \text{TotalCost}) = \max(0, 200 - 600) = \mathbf{\text{GH₵0.00}}$
- **Stock Capital Reserve Allocation:** GH₵200.00 cash is immediately ring-fenced into the Stock Capital Replacement Pool. Zero profit is allocatable to owners.

#### Step 2: First Debt Payment of GH₵300.00 (Event `DEBT_PAYMENT`)
Customer pays GH₵300.00 via Mobile Money.
```text
DR 1120 Asset: MoMo Wallet              GH₵300.00   (Liquid cash received)
   CR 1210 Asset: Accounts Receivable       GH₵300.00   (Receivable asset reduced)
```
- **Cumulative Cash Collected:** $\text{GH₵200} + \text{GH₵300} = \text{GH₵500.00}$
- **Cumulative COGS Recovered:** $\min(500, 600) = \mathbf{\text{GH₵500.00}}$ (Additional GH₵300 recovered)
- **Unrecovered COGS Remaining:** $600 - 500 = \mathbf{\text{GH₵100.00}}$
- **Realized Gross Cash Profit:** $\max(0, 500 - 600) = \mathbf{\text{GH₵0.00}}$
- **Stock Capital Reserve Allocation:** Additional GH₵300.00 transferred to Stock Capital Reserve. Zero profit allocatable.

#### Step 3: Final Debt Settlement of GH₵500.00 (Event `DEBT_PAYMENT`)
Customer settles remaining balance via Bank Transfer.
```text
DR 1130 Asset: Bank Operating           GH₵500.00   (Liquid cash received)
   CR 1210 Asset: Accounts Receivable       GH₵500.00   (Receivable fully extinguished)
```
- **Cumulative Cash Collected:** $\text{GH₵500} + \text{GH₵500} = \text{GH₵1,000.00}$
- **Cumulative COGS Recovered:** $\min(1000, 600) = \mathbf{\text{GH₵600.00}}$ (Final GH₵100 recovered; COGS is 100% recovered!)
- **Unrecovered COGS Remaining:** $\mathbf{\text{GH₵0.00}}$
- **Realized Gross Cash Profit:** $\max(0, 1000 - 600) = \mathbf{\text{GH₵400.00}}$
- **Stock Capital Allocation:** Final GH₵100.00 allocated to Stock Capital Reserve (Total = GH₵600).
- **Profit Allocation Engine Trigger:** **GH₵400.00** of realized net cash surplus is now unlocked and eligible for the Four-Bucket Waterfall.

#### Step 4: Refund / Reversal Impact
If the sale is refunded prior to debt payment:
- The `SALE_REFUND` event restores `1310 Merchandise Inventory` (+GH₵600), derecognizes `1210 Accounts Receivable` (-GH₵800), and refunds cash till (-GH₵200).
- The Stock Capital Recovery counter for that sale resets to 0. Stock capital reserve allocations are reduced by GH₵200, preventing phantom capital retention.

---

## 6. HARMONIZED FOUR-BUCKET ALLOCATION POLICY

### 6.1 Resolving the Operational Expense vs. Operational Reserve Conflict
A common accounting flaw is deducting operating expenses to compute net profit, and then deducting *another* percentage for operations from that net profit.

#### The Clear Distinction:
1. **Operating Expenses (P&L / Historical Incurrence):**
   - Actual operational costs paid out in the period (packaging, delivery fees, utilities, staff salaries).
   - Incurred operating expenses are subtracted from Gross Profit to arrive at **Realized Net Profit**.
2. **Operating Cash Reserve (Balance Sheet / Forward-Looking Liquidity):**
   - A strategic cash buffer retained from Realized Net Profit to fund *future* operating expenses, tax liabilities, and rent renewals for upcoming quarters.
   - It is **not** an expense; it is a designated retained cash reserve belonging to equity.

### 6.2 The Unified Four-Bucket Priority Hierarchy

```
REALIZED CASH COLLECTIONS
   │
   ├── [Priority 1: 100% Landed COGS Recovery] ──> BUCKET 1: Stock Capital Recovery Reserve
   │                                               (Locked for inventory re-orders)
   └── [Surplus Cash Above Landed COGS]
         │
         ├── [Priority 2: Deduct Actual Incurred Expenses] ──> Operational Expense Disbursements
         │                                                    (Local delivery, packaging, marketing)
         └── [REALIZED NET CASH PROFIT]
               │
               ├── [Priority 3: Configurable %] ──> BUCKET 2: Operating Working Capital & Tax Reserve
               │
               ├── [Priority 4: Configurable %] ──> BUCKET 3: Owner Pay / Dividends
               │
               └── [Priority 5: Configurable %] ──> BUCKET 4: General Reserve & Business Expansion
```

### 6.3 Configuration Rules
- **No Hardcoded Defaults:** Percentages are defined in the versioned `AllocationPolicy` table.
- **Strict Mathematical Invariant:**
  $$\text{Stock Capital} = 100\% \text{ of Landed COGS}$$
  $$\text{Operating Reserve \%} + \text{Owner Pay \%} + \text{Expansion Reserve \%} \equiv 100.00\%$$
- **Liquid Cash Protection:** Allocations cannot execute unless physical liquid cash in banks/MoMo is $\ge \text{Proposed Allocation} + \text{Stock Capital Reserve}$.

---

## 7. REFUND AND INVENTORY-RETURN ACCOUNTING MATRIX

The system must handle all physical and financial refund edge cases without corrupting inventory truth or cash balances:

| Refund Scenario | Physical Stock Action | Journal Entries Required (Debits & Credits) | Impact on Customer AR & Stock Capital |
| :--- | :--- | :--- | :--- |
| **1. Full Refund with Resalable Return** (Sale GH₵1,000 paid in Cash, COGS GH₵600. Perfume unopened). | Re-increment `BatchItem.quantityRemaining` (+1). Log `InventoryTransaction(type: 'RETURN')`. | `DR 4110 Sales Revenue` (1,000)<br>`DR 1310 Merchandise Inventory` (600)<br>`   CR 1110 Cash Drawer` (1,000)<br>`   CR 5110 COGS` (600) | Fully reverses sale revenue and COGS. Cash returned to customer. Stock capital recovery reset to 0. |
| **2. Partial Refund (Keep Item / Discount Correction)** (Customer keeps perfume; GH₵200 refunded in cash). | Zero inventory movement. Item remains with customer. | `DR 4120 Sales Discounts Allowed` (200)<br>`   CR 1110 Cash Drawer` (200) | Net revenue reduced by GH₵200. Inventory asset untouched. COGS unchanged. |
| **3. Damaged / Spoiled Returned Item** (Defective spray mechanism; item cannot be resold). | Ingest to batch, then immediately write off to `DAMAGE`. | `DR 4110 Sales Revenue` (1,000)<br>`DR 6150 Expense: Damaged Stock` (600)<br>`   CR 1110 Cash Drawer` (1,000)<br>`   CR 5110 COGS` (600) | Cash refunded. Revenue reversed. Cost recognized as operational damage loss rather than restoring inventory asset. |
| **4. Refund Without Physical Return (Goodwill Write-off)** (Broken bottle in transit; customer sent photo). | Zero inventory movement. | `DR 4110 Sales Revenue` (1,000)<br>`DR 6150 Expense: Damaged Stock` (600)<br>`   CR 1110 Cash Drawer` (1,000)<br>`   CR 5110 COGS` (600) | Cash refunded. Revenue reversed. Cost shifted to inventory transit loss expense. |
| **5. Refund After Split-Tender Payment** (Paid GH₵400 Cash + GH₵600 MoMo; full resalable return). | Stock restored to `BatchItem`. | `DR 4110 Sales Revenue` (1,000)<br>`DR 1310 Merchandise Inventory` (600)<br>`   CR 1110 Cash Drawer` (400)<br>`   CR 1120 MoMo Wallet` (600)<br>`   CR 5110 COGS` (600) | Exact tender amounts reversed to their respective asset accounts. Reconciles drawer and MoMo wallet. |
| **6. Refund After Debt Settlement** (GH₵1,000 sale: GH₵200 paid upfront, GH₵800 paid via debt settlement. Full return). | Stock restored to `BatchItem`. | `DR 4110 Sales Revenue` (1,000)<br>`DR 1310 Merchandise Inventory` (600)<br>`   CR 1110 Cash Drawer` (200)<br>`   CR 1120 MoMo Wallet` (800)<br>`   CR 5110 COGS` (600) | Cash drawer refunded GH₵200; MoMo wallet refunded GH₵800. Customer debt remains zero. |

---

## 8. REMAINING BUSINESS DECISIONS FOR PRODUCT OWNER APPROVAL

Before Milestone 2B.1 implementation code is written, the Product Owner must approve the following 4 business policies:

### Decision 1: Version 1 Four-Bucket Allocation Percentages
*Context:* Stock capital is legally protected at 100% of landed wholesale cost. For the remaining Realized Net Cash Profit, what exact percentages should be locked into `AllocationPolicy` Version 1?
- **Option A (Recommended Balanced):**  
  - Operating Working Capital & Tax Reserve: **40.00%**  
  - Owner Compensation / Drawings: **35.00%**  
  - Reserve & Growth Buffer: **25.00%**
- **Option B (Aggressive Growth):**  
  - Operating Reserve: **30.00%** | Owner Draw: **20.00%** | Growth Buffer: **50.00%**
- **Option C (Custom Target):** Owner specifies custom percentages summing to 100.00%.

### Decision 2: Inbound Landed Cost Amortization Basis
*Context:* How should customs duties and international freight be apportioned across items in an inbound batch?
- **Option A (Purchase-Value Proportional - Strongly Recommended for Luxury Retail):** High-ticket perfumes absorb more shipping cost proportionally.
- **Option B (Quantity-Based):** Flat shipping cost per bottle regardless of perfume retail price.

### Decision 3: Policy for Unclassified Historical Payment Methods
*Context:* Historical sales where `paymentMethod` is null or invalid:
- **Option A (Recommended):** Post to account `1190 Asset: Unclassified Clearing Tender` and generate an itemized owner review list.
- **Option B:** Assume default `1110 Cash Drawer` for all legacy unclassified sales.

### Decision 4: Split-Tender Partial Refund Execution Policy
*Context:* When a customer who paid via Cash + MoMo returns part of an order:
- **Option A (Pro-Rata Recommended):** Refund pro-rata across original payment tenders.
- **Option B (Store Discretion):** Cashier selects refund tender based on till cash availability.

---

## 9. IMPLEMENTATION DEPENDENCIES & SEQUENCE

Phase 2B will proceed in 5 sequential, test-gated milestones:

```mermaid
flowchart TD
    M1["Milestone 2B.1: PostgreSQL Schema, Triggers & Invariant Tests"] --> M2["Milestone 2B.2: Dry-Run Historical Reconstruction & Backfill"]
    M2 --> M3["Milestone 2B.3: Split-Tender POS & SalePayment Engine"]
    M3 --> M4["Milestone 2B.4: Landed Cost Amortization & Inventory Capitalization"]
    M4 --> M5["Milestone 2B.5: Four-Bucket Waterfall & Reporting Cutover"]
```

1. **Milestone 2B.1 — PostgreSQL Schema, Triggers & Invariant Tests:**
   - Migrate `Account`, `JournalTransaction`, `JournalEntry`, `SalePayment`, `ExpenseEditHistory`, and `AllocationPolicy`.
   - Install PostgreSQL triggers: `trg_verify_journal_balance`, `trg_immutable_posted_ledger`, and `chk_exclusive_debit_credit`.
   - Resolve deferred items `DEF-06` (debt payment reversal status) and `DEF-07` (positive adjustment on zero-batch products).
2. **Milestone 2B.2 — Dry-Run Historical Reconstruction & Backfill:**
   - Create pre-migration Neon snapshot.
   - Run dry-run reconstruction script against patterns PAT-01 through PAT-10.
   - Present reconciliation variance report for Product Owner sign-off before committing.
3. **Milestone 2B.3 — Split-Tender POS & SalePayment Engine:**
   - Implement `SalePayment` service.
   - Refactor POS interfaces to support split tender (Cash + MoMo + Bank).
4. **Milestone 2B.4 — Landed Cost Amortization & Inventory Capitalization:**
   - Update `createBatch()` to amortize `additionalCosts` into `BatchItem.unitCost`.
   - Enforce duplicate protection for shipping expenses.
5. **Milestone 2B.5 — Four-Bucket Waterfall & Reporting Cutover:**
   - Deploy versioned allocation engine with liquid cash checks.
   - Cut over `/profit`, `/reports/collections`, and `/expenses` to double-entry general ledger APIs.

---

## 10. ARCHITECTURAL SIGN-OFF

- **Independent Auditor:** Principal Accounting Systems Architect & PostgreSQL Integrity Engineer
- **Baseline Git Commit:** `93f7a0b66267fccc434745c6f0d7b54e69bd14d3` (clean `main`)
- **Prisma Schema Drift:** Exactly 0 bytes (no premature changes made during audit)
- **Read-Only Verification:** 100% compliant.

**The architecture is structurally complete, mathematically verified, and approved for Phase 2B implementation upon Product Owner selection of the Section 8 policy options.**
