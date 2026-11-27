import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import {
  Prisma,
  SupplierInvoiceStatus,
  SupplierInvoiceLineType,
  SupplierPaymentStatus,
  SupplierCreditStatus,
  SupplierCreditLineType,
} from "@prisma/client";

export enum SupplierCreditApplicationStatus {
  APPLIED = "APPLIED",
  REVERSED = "REVERSED",
  REALLOCATED = "REALLOCATED",
}
import {
  createFinancialEvent,
  createJournalTransaction,
  reverseJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";
import { checkPostingCutoverEligibility } from "./expenses";

/**
 * Currency Utility: Converts currency decimal/number into authoritative integer pesewas
 */
export function toPesewas(amount: number | string | Prisma.Decimal): bigint {
  const num = typeof amount === "string" ? parseFloat(amount) : Number(amount || 0);
  if (isNaN(num)) return BigInt(0);
  return BigInt(Math.round(num * 100));
}

export function fromPesewas(pesewas: bigint): number {
  return Number(pesewas) / 100;
}

/**
 * Authoritative COA Verification for Supplier Invoices and Accounts Payable:
 * - 2110: Liability: Accounts Payable (Supplier/Freight) | Category: LIABILITY | NormalBalance: CREDIT
 *
 * Supported Operating Expense Debit Account Codes:
 * - 6110: Transport & Customer Delivery
 * - 6120: Packaging & Supplies
 * - 6130: Marketing & Influencers
 * - 6140: Store Operations & Utilities
 *
 * POLICY GUARD (Issue A - Inventory Recognition):
 * Direct debit to Account 1310 (Merchandise Inventory) is STRICTLY BLOCKED for standalone supplier invoices.
 * An invoice alone does not prove physical receipt or create FIFO batches.
 * Goods inventory capitalization requires physical batch receipt verification, which is coordinated with Stage 4 landed-cost clearing.
 * Attempting to debit 1310 on a standalone invoice fails closed.
 */
export const ACCOUNTS_PAYABLE_CODE = "2110";

export const PERMITTED_DEBIT_ACCOUNT_CODES = new Set([
  "6110",
  "6120",
  "6130",
  "6140",
]);

export const PERMITTED_PAYMENT_TENDER_CODES = new Set([
  "1110", // Cash Drawer (Store Till)
  "1120", // Mobile Money Wallet (Merchant)
  "1130", // Commercial Bank (Operating)
]);

export function validateInvoiceDebitAccountCode(code: string): string {
  const clean = code.trim();
  if (clean === "1310") {
    throw new Error(
      "Inventory Recognition Policy Violation: Direct posting of supplier invoices to Account 1310 (Merchandise Inventory) without verified physical goods receipt is prohibited. An invoice alone must never create inventory asset balances or FIFO batches. Operating expense lines (6110, 6120, 6130, 6140) are permitted."
    );
  }
  if (clean === "1390") {
    throw new Error(
      "Landed Cost Clearing Boundary: Account 1390 is reserved exclusively for Stage 4 Landed Cost Clearing."
    );
  }
  if (PERMITTED_DEBIT_ACCOUNT_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Account Error: Account code '${clean}' is not an authorized debit account for supplier invoices. Permitted operating accounts: 6110, 6120, 6130, 6140.`
  );
}

export function validateCreditOffsetAccountCode(code: string): string {
  const clean = code.trim();
  if (clean === "1310") {
    throw new Error(
      "Inventory Credit Policy Violation: Automatic credit to Account 1310 (Merchandise Inventory) without physical return or batch adjustment verification is prohibited. Operating expense credits (6110, 6120, 6130, 6140) are permitted."
    );
  }
  if (clean === "1390") {
    throw new Error(
      "Landed Cost Clearing Boundary: Account 1390 is reserved exclusively for Stage 4 Landed Cost Clearing."
    );
  }
  if (PERMITTED_DEBIT_ACCOUNT_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Account Error: Account code '${clean}' is not an authorized offset account for supplier credits. Permitted operating accounts: 6110, 6120, 6130, 6140.`
  );
}

export function validateSupplierPaymentTenderCode(code: string): string {
  const clean = code.trim();
  if (PERMITTED_PAYMENT_TENDER_CODES.has(clean)) {
    return clean;
  }
  throw new Error(
    `COA Settlement Error: Tender code '${clean}' is not an authorized liquid asset account. Permitted tender accounts: 1110 (Cash Drawer), 1120 (MoMo Wallet), 1130 (Bank Operating).`
  );
}

// =========================================================================
// 1. SUPPLIER INVOICE LIFECYCLE
// =========================================================================

export interface CreateSupplierInvoiceLineInput {
  lineNumber: number;
  description: string;
  amount: number;
  lineType?: SupplierInvoiceLineType;
  debitAccountCode: string;
}

export interface CreateSupplierInvoiceInput {
  businessId: string;
  supplierId: string;
  invoiceNumber: string;
  invoiceDate: Date | string;
  dueDate?: Date | string | null;
  notes?: string | null;
  createdById?: string | null;
  lines: CreateSupplierInvoiceLineInput[];
}

export async function createSupplierInvoice(input: CreateSupplierInvoiceInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  const cleanInvoiceNumber = input.invoiceNumber.trim();
  if (!cleanInvoiceNumber) {
    throw new Error("Invoice number is required");
  }
  if (!input.lines || input.lines.length === 0) {
    throw new Error("A supplier invoice must contain at least one line item");
  }

  // Tenant-scoped supplier validation
  const supplier = await db.supplier.findFirst({
    where: { id: input.supplierId, businessId: input.businessId },
  });
  if (!supplier) {
    throw new Error("Supplier not found or belongs to another business tenant");
  }

  // Calculate total amounts in pesewas
  let totalPesewas = BigInt(0);
  const validatedLines = input.lines.map((line, idx) => {
    if (line.amount <= 0) {
      throw new Error(`Line ${line.lineNumber || idx + 1}: Amount must be positive`);
    }
    const validatedAccount = validateInvoiceDebitAccountCode(line.debitAccountCode);
    const linePesewas = toPesewas(line.amount);
    totalPesewas += linePesewas;

    return {
      lineNumber: line.lineNumber || idx + 1,
      description: line.description.trim() || `Invoice line ${idx + 1}`,
      amount: new Prisma.Decimal(Number(linePesewas) / 100),
      amountPesewas: linePesewas,
      lineType: line.lineType || SupplierInvoiceLineType.OPERATING_EXPENSE,
      debitAccountCode: validatedAccount,
    };
  });

  const totalAmountDecimal = new Prisma.Decimal(Number(totalPesewas) / 100);

  return await db.supplierInvoice.create({
    data: {
      businessId: input.businessId,
      supplierId: input.supplierId,
      invoiceNumber: cleanInvoiceNumber,
      invoiceDate: new Date(input.invoiceDate),
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      totalAmount: totalAmountDecimal,
      totalAmountPesewas: totalPesewas,
      status: SupplierInvoiceStatus.DRAFT,
      notes: input.notes?.trim() || null,
      createdById: input.createdById || null,
      lines: {
        create: validatedLines,
      },
    },
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      supplier: true,
    },
  });
}

export interface UpdateSupplierInvoiceInput {
  businessId: string;
  invoiceId: string;
  supplierId?: string;
  invoiceNumber?: string;
  invoiceDate?: Date | string;
  dueDate?: Date | string | null;
  notes?: string | null;
  lines?: CreateSupplierInvoiceLineInput[];
}

export async function updateSupplierInvoice(input: UpdateSupplierInvoiceInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  const existing = await db.supplierInvoice.findFirst({
    where: { id: input.invoiceId, businessId: input.businessId },
    include: { lines: true },
  });

  if (!existing) {
    throw new Error("Supplier invoice not found");
  }

  if (existing.status !== SupplierInvoiceStatus.DRAFT) {
    throw new Error(
      `Financial Integrity Violation: Only DRAFT supplier invoices can be edited. Current status is ${existing.status}.`
    );
  }

  // If lines are being updated, recalculate total
  let totalPesewas = existing.totalAmountPesewas;
  let totalAmountDecimal = existing.totalAmount;

  return await db.$transaction(async (tx: any) => {
    if (input.lines && input.lines.length > 0) {
      // Delete old lines
      await tx.supplierInvoiceLine.deleteMany({
        where: { invoiceId: existing.id },
      });

      totalPesewas = BigInt(0);
      const validatedLines = input.lines.map((line, idx) => {
        if (line.amount <= 0) {
          throw new Error(`Line ${line.lineNumber || idx + 1}: Amount must be positive`);
        }
        const validatedAccount = validateInvoiceDebitAccountCode(line.debitAccountCode);
        const linePesewas = toPesewas(line.amount);
        totalPesewas += linePesewas;

        return {
          invoiceId: existing.id,
          lineNumber: line.lineNumber || idx + 1,
          description: line.description.trim() || `Invoice line ${idx + 1}`,
          amount: new Prisma.Decimal(Number(linePesewas) / 100),
          amountPesewas: linePesewas,
          lineType: line.lineType || SupplierInvoiceLineType.OPERATING_EXPENSE,
          debitAccountCode: validatedAccount,
        };
      });

      await tx.supplierInvoiceLine.createMany({
        data: validatedLines,
      });

      totalAmountDecimal = new Prisma.Decimal(Number(totalPesewas) / 100);
    }

    return await tx.supplierInvoice.update({
      where: { id: existing.id },
      data: {
        supplierId: input.supplierId || existing.supplierId,
        invoiceNumber: input.invoiceNumber ? input.invoiceNumber.trim() : existing.invoiceNumber,
        invoiceDate: input.invoiceDate ? new Date(input.invoiceDate) : existing.invoiceDate,
        dueDate: input.dueDate !== undefined ? (input.dueDate ? new Date(input.dueDate) : null) : existing.dueDate,
        totalAmount: totalAmountDecimal,
        totalAmountPesewas: totalPesewas,
        notes: input.notes !== undefined ? (input.notes ? input.notes.trim() : null) : existing.notes,
      },
      include: {
        lines: { orderBy: { lineNumber: "asc" } },
        supplier: true,
      },
    });
  });
}

export interface PostSupplierInvoiceInput {
  businessId: string;
  invoiceId: string;
  userId: string;
}

export async function postSupplierInvoice(input: PostSupplierInvoiceInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  return await db.$transaction(async (tx: any) => {
    // 1. Transactional advisory lock on invoice to serialize concurrent posting
    const lockKey = `sup_inv_post:${input.businessId}:${input.invoiceId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const invoice = await tx.supplierInvoice.findFirst({
      where: { id: input.invoiceId.trim(), businessId: input.businessId },
      include: { lines: { orderBy: { lineNumber: "asc" } }, supplier: true },
    });

    if (!invoice) {
      throw new Error("Supplier invoice not found");
    }

    // Idempotent return if already posted
    if (invoice.status === SupplierInvoiceStatus.POSTED || invoice.status === SupplierInvoiceStatus.PARTIALLY_PAID || invoice.status === SupplierInvoiceStatus.PAID) {
      return { invoice, idempotentReplay: true };
    }

    if (invoice.status !== SupplierInvoiceStatus.DRAFT) {
      throw new Error(`Cannot post invoice with status ${invoice.status}. Only DRAFT invoices can be posted.`);
    }

    // 2. Cutover eligibility gate
    const gate = await checkPostingCutoverEligibility(input.businessId);
    if (!gate.eligible) {
      throw new Error(gate.reason || "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved.");
    }

    // 3. Find Accounts Payable Account (2110)
    const apAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: ACCOUNTS_PAYABLE_CODE, isActive: true },
    });
    if (!apAccount) {
      throw new Error(`Posting Accounts Error: Accounts Payable account (${ACCOUNTS_PAYABLE_CODE}) not found or inactive.`);
    }

    // 4. Validate debit accounts for each line and build journal lines
    const journalLines: any[] = [];
    let calculatedDebitSum = 0;

    for (const line of invoice.lines) {
      const debitAccount = await tx.account.findFirst({
        where: { businessId: input.businessId, code: line.debitAccountCode, isActive: true },
      });
      if (!debitAccount) {
        throw new Error(`Posting Accounts Error: Debit account (${line.debitAccountCode}) not found or inactive.`);
      }

      const lineAmountNum = line.amount.toNumber();
      calculatedDebitSum = Math.round((calculatedDebitSum + lineAmountNum) * 100) / 100;

      journalLines.push({
        accountId: debitAccount.id,
        debit: lineAmountNum,
        credit: 0,
        description: line.description,
      });
    }

    // 5. Add single balancing credit line to Accounts Payable (2110)
    journalLines.push({
      accountId: apAccount.id,
      debit: 0,
      credit: invoice.totalAmount.toNumber(),
      description: `Accounts Payable: ${invoice.supplier.name} Inv #${invoice.invoiceNumber}`,
    });

    // 6. Create FinancialEvent and JournalTransaction
    const event = await createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.EXPENSE_ACCRUAL,
        sourceType: "SUPPLIER_INVOICE",
        sourceId: invoice.id,
        idempotencyKey: `sup_inv_post_${invoice.id}`,
        metadata: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          supplierId: invoice.supplierId,
          totalAmountPesewas: invoice.totalAmountPesewas.toString(),
        },
      },
      tx
    );

    const journal = await createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Supplier Invoice: ${invoice.supplier.name} (#${invoice.invoiceNumber})`,
        transactionDate: invoice.invoiceDate,
        eventId: event.id,
        postedById: input.userId,
        lines: journalLines,
      },
      tx
    );

    // 7. Update status to POSTED
    const posted = await tx.supplierInvoice.update({
      where: { id: invoice.id },
      data: {
        status: SupplierInvoiceStatus.POSTED,
        postedAt: new Date(),
        postedById: input.userId,
        journalEntryId: journal.id,
      },
      include: {
        lines: { orderBy: { lineNumber: "asc" } },
        supplier: true,
      },
    });

    return { invoice: posted, idempotentReplay: false };
  });
}

export interface ReverseSupplierInvoiceInput {
  businessId: string;
  invoiceId: string;
  userId: string;
  reason: string;
}

export async function reverseSupplierInvoice(input: ReverseSupplierInvoiceInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await db.$transaction(async (tx: any) => {
    // Advisory lock
    const lockKey = `sup_inv_rev:${input.businessId}:${input.invoiceId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const original = await tx.supplierInvoice.findFirst({
      where: { id: input.invoiceId.trim(), businessId: input.businessId },
      include: { lines: true },
    });

    if (!original) {
      throw new Error("Supplier invoice not found");
    }

    if (original.status === SupplierInvoiceStatus.REVERSED) {
      throw new Error("Duplicate Reversal Error: This supplier invoice has already been reversed");
    }

    if (original.status !== SupplierInvoiceStatus.POSTED) {
      throw new Error(
        `Financial Integrity Error: Cannot reverse invoice with status ${original.status}. Invoices with payments or credits must reverse payment/credit allocations first.`
      );
    }

    if (original.paidAmountPesewas > BigInt(0) || original.creditedAmountPesewas > BigInt(0)) {
      throw new Error(
        "Financial Integrity Error: Cannot reverse invoice with applied payments or credits. Reverse allocations first."
      );
    }

    let reversalJournalId: string | null = null;
    if (original.journalEntryId) {
      const reversedJournal = await reverseJournalTransaction(
        {
          businessId: input.businessId,
          transactionId: original.journalEntryId,
          reason: input.reason.trim(),
          reversedById: input.userId,
        },
        tx
      );
      reversalJournalId = reversedJournal.id;
    }

    // Create compensating invoice record (Audit reference)
    const compensating = await tx.supplierInvoice.create({
      data: {
        businessId: input.businessId,
        supplierId: original.supplierId,
        invoiceNumber: `[REV] ${original.invoiceNumber}-${Date.now().toString().slice(-4)}`,
        invoiceDate: new Date(),
        totalAmount: new Prisma.Decimal(0),
        totalAmountPesewas: BigInt(0),
        status: SupplierInvoiceStatus.REVERSED,
        createdById: input.userId,
        notes: `Compensating audit trace reference for Invoice #${original.id}. Reason: ${input.reason.trim()}`,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
      },
    });

    // Mark original as REVERSED
    const updatedOriginal = await tx.supplierInvoice.update({
      where: { id: original.id },
      data: {
        status: SupplierInvoiceStatus.REVERSED,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
        compensatingInvoiceId: compensating.id,
      },
    });

    return { original: updatedOriginal, compensating };
  });
}

// =========================================================================
// 2. SUPPLIER PAYMENT LIFECYCLE
// =========================================================================

export interface SupplierPaymentAllocationItem {
  invoiceId: string;
  amount: number;
}

export interface RecordSupplierPaymentInput {
  businessId: string;
  supplierId: string;
  paymentReference: string;
  paymentDate?: Date | string;
  tenderCode: string;
  amount: number;
  allocations: SupplierPaymentAllocationItem[];
  notes?: string | null;
  idempotencyKey?: string | null;
  userId?: string | null;
}

export async function recordSupplierPayment(input: RecordSupplierPaymentInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  const cleanRef = input.paymentReference.trim();
  if (!cleanRef) {
    throw new Error("Payment reference is required");
  }
  if (input.amount <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }

  // Single-tender enforcement
  const validatedTenderCode = validateSupplierPaymentTenderCode(input.tenderCode);

  const paymentPesewas = toPesewas(input.amount);

  // Unapplied payments policy: Allocations are mandatory; payments must fully allocate
  if (!input.allocations || input.allocations.length === 0) {
    throw new Error(
      "Unapplied Payment Policy Violation: Unapplied supplier payments are blocked pending approval. Each supplier payment must allocate to specific posted invoices."
    );
  }

  // Idempotency check
  if (input.idempotencyKey && input.idempotencyKey.trim()) {
    const existing = await db.supplierPayment.findFirst({
      where: { idempotencyKey: input.idempotencyKey.trim(), businessId: input.businessId },
      include: { allocations: true },
    });
    if (existing) {
      return { payment: existing, idempotentReplay: true };
    }
  }

  return await db.$transaction(async (tx: any) => {
    // Advisory lock on supplier to serialize concurrent payments
    const lockKey = `sup_pay:${input.businessId}:${input.supplierId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const supplier = await tx.supplier.findFirst({
      where: { id: input.supplierId, businessId: input.businessId },
    });
    if (!supplier) {
      throw new Error("Supplier not found or belongs to another business tenant");
    }

    // Validate cutover eligibility
    const gate = await checkPostingCutoverEligibility(input.businessId);
    if (!gate.eligible) {
      throw new Error(gate.reason || "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved.");
    }

    // Verify liquid tender account (1110, 1120, 1130)
    const tenderAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: validatedTenderCode, isActive: true },
    });
    if (!tenderAccount) {
      throw new Error(`Settlement Account Error: Tender account (${validatedTenderCode}) not found or inactive.`);
    }

    // Verify Accounts Payable account (2110)
    const apAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: ACCOUNTS_PAYABLE_CODE, isActive: true },
    });
    if (!apAccount) {
      throw new Error(`Posting Accounts Error: Accounts Payable account (${ACCOUNTS_PAYABLE_CODE}) not found or inactive.`);
    }

    // Sum allocations and validate against invoice balances
    let totalAllocatedPesewas = BigInt(0);
    const validatedAllocations: { invoice: any; allocPesewas: bigint }[] = [];

    for (const alloc of input.allocations) {
      if (alloc.amount <= 0) {
        throw new Error(`Allocation to invoice ${alloc.invoiceId} must be positive`);
      }
      const allocPesewas = toPesewas(alloc.amount);
      totalAllocatedPesewas += allocPesewas;

      const invoice = await tx.supplierInvoice.findFirst({
        where: { id: alloc.invoiceId, businessId: input.businessId },
      });
      if (!invoice) {
        throw new Error(`Supplier invoice ${alloc.invoiceId} not found`);
      }
      if (invoice.supplierId !== input.supplierId) {
        throw new Error(`Cross-Supplier Error: Invoice ${invoice.invoiceNumber} does not belong to supplier ${supplier.name}`);
      }
      if (invoice.status !== SupplierInvoiceStatus.POSTED && invoice.status !== SupplierInvoiceStatus.PARTIALLY_PAID) {
        throw new Error(`Cannot pay invoice ${invoice.invoiceNumber} with status ${invoice.status}`);
      }

      // Check remaining unpaid balance
      const remainingBalancePesewas = invoice.totalAmountPesewas - invoice.paidAmountPesewas - invoice.creditedAmountPesewas;
      if (allocPesewas > remainingBalancePesewas) {
        throw new Error(
          `Overpayment Violation: Allocation of GH₵${Number(allocPesewas) / 100} exceeds remaining balance of GH₵${Number(remainingBalancePesewas) / 100} for invoice ${invoice.invoiceNumber}.`
        );
      }

      validatedAllocations.push({ invoice, allocPesewas });
    }

    // Enforce total allocation equals payment amount exactly
    if (totalAllocatedPesewas !== paymentPesewas) {
      throw new Error(
        `Allocation Mismatch Violation: Total allocated (GH₵${Number(totalAllocatedPesewas) / 100}) must exactly equal payment amount (GH₵${Number(paymentPesewas) / 100}). Unapplied balances are prohibited.`
      );
    }

    // Create GL Journal: Debit AP (2110), Credit Liquid Asset (1110/1120/1130)
    const paymentAmountDecimal = new Prisma.Decimal(Number(paymentPesewas) / 100);

    const event = await createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.EXPENSE_PAYMENT,
        sourceType: "SUPPLIER_PAYMENT",
        sourceId: cleanRef,
        idempotencyKey: input.idempotencyKey?.trim() || `sup_pay_${Date.now()}`,
        metadata: {
          supplierId: input.supplierId,
          paymentReference: cleanRef,
          totalAmountPesewas: paymentPesewas.toString(),
          tenderCode: validatedTenderCode,
        },
      },
      tx
    );

    const journal = await createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Supplier Payment: ${supplier.name} (${cleanRef})`,
        transactionDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
        eventId: event.id,
        postedById: input.userId || null,
        lines: [
          {
            accountId: apAccount.id,
            debit: paymentAmountDecimal.toNumber(),
            credit: 0,
            description: `AP Settlement: ${supplier.name}`,
          },
          {
            accountId: tenderAccount.id,
            debit: 0,
            credit: paymentAmountDecimal.toNumber(),
            description: `Payment via Tender ${validatedTenderCode}`,
          },
        ],
      },
      tx
    );

    // Create SupplierPayment record
    const paymentRecord = await tx.supplierPayment.create({
      data: {
        businessId: input.businessId,
        supplierId: input.supplierId,
        paymentReference: cleanRef,
        paymentDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
        totalAmount: paymentAmountDecimal,
        totalAmountPesewas: paymentPesewas,
        tenderCode: validatedTenderCode,
        status: SupplierPaymentStatus.POSTED,
        notes: input.notes?.trim() || null,
        idempotencyKey: input.idempotencyKey?.trim() || null,
        createdById: input.userId || null,
        journalEntryId: journal.id,
      },
    });

    // Create allocation records and update invoice balances
    for (const { invoice, allocPesewas } of validatedAllocations) {
      await tx.supplierInvoicePayment.create({
        data: {
          businessId: input.businessId,
          paymentId: paymentRecord.id,
          invoiceId: invoice.id,
          amount: new Prisma.Decimal(Number(allocPesewas) / 100),
          amountPesewas: allocPesewas,
        },
      });

      const newPaidPesewas = invoice.paidAmountPesewas + allocPesewas;
      const newPaidDecimal = new Prisma.Decimal(Number(newPaidPesewas) / 100);
      const isFullySettled = newPaidPesewas + invoice.creditedAmountPesewas >= invoice.totalAmountPesewas;

      await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: newPaidDecimal,
          paidAmountPesewas: newPaidPesewas,
          status: isFullySettled ? SupplierInvoiceStatus.PAID : SupplierInvoiceStatus.PARTIALLY_PAID,
        },
      });
    }

    return { payment: paymentRecord, idempotentReplay: false };
  });
}

export interface ReverseSupplierPaymentInput {
  businessId: string;
  paymentId: string;
  userId: string;
  reason: string;
}

export async function reverseSupplierPayment(input: ReverseSupplierPaymentInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await db.$transaction(async (tx: any) => {
    // Advisory lock
    const lockKey = `sup_pay_rev:${input.businessId}:${input.paymentId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const originalPayment = await tx.supplierPayment.findFirst({
      where: { id: input.paymentId.trim(), businessId: input.businessId },
      include: { allocations: true },
    });

    if (!originalPayment) {
      throw new Error("Supplier payment record not found");
    }

    if (originalPayment.status === SupplierPaymentStatus.REVERSED) {
      throw new Error("Duplicate Reversal Error: This supplier payment has already been reversed");
    }

    // Invert GL Journal
    let reversalJournalId: string | null = null;
    if (originalPayment.journalEntryId) {
      const reversedJournal = await reverseJournalTransaction(
        {
          businessId: input.businessId,
          transactionId: originalPayment.journalEntryId,
          reason: input.reason.trim(),
          reversedById: input.userId,
        },
        tx
      );
      reversalJournalId = reversedJournal.id;
    }

    // Roll back invoice balances
    for (const alloc of originalPayment.allocations) {
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({
        where: { id: alloc.invoiceId },
      });

      const updatedPaidPesewas = invoice.paidAmountPesewas - alloc.amountPesewas;
      const updatedPaidDecimal = new Prisma.Decimal(Number(updatedPaidPesewas) / 100);

      let updatedStatus: SupplierInvoiceStatus = SupplierInvoiceStatus.POSTED;
      if (updatedPaidPesewas > BigInt(0) || invoice.creditedAmountPesewas > BigInt(0)) {
        updatedStatus = SupplierInvoiceStatus.PARTIALLY_PAID;
      }

      await tx.supplierInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: updatedPaidDecimal,
          paidAmountPesewas: updatedPaidPesewas,
          status: updatedStatus,
        },
      });
    }

    // Create compensating payment audit trace record
    const compensating = await tx.supplierPayment.create({
      data: {
        businessId: input.businessId,
        supplierId: originalPayment.supplierId,
        paymentReference: `[REV] ${originalPayment.paymentReference}`,
        paymentDate: new Date(),
        totalAmount: new Prisma.Decimal(0),
        totalAmountPesewas: BigInt(0),
        tenderCode: originalPayment.tenderCode,
        status: SupplierPaymentStatus.REVERSED,
        notes: `Compensating audit trace reference for Payment #${originalPayment.id}. Reason: ${input.reason.trim()}`,
        createdById: input.userId,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
      },
    });

    // Mark original as REVERSED
    const updatedOriginal = await tx.supplierPayment.update({
      where: { id: originalPayment.id },
      data: {
        status: SupplierPaymentStatus.REVERSED,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
        compensatingPaymentId: compensating.id,
      },
    });

    return { original: updatedOriginal, compensating };
  });
}

// =========================================================================
// 3. SUPPLIER CREDIT LIFECYCLE
// =========================================================================

export interface CreateSupplierCreditLineInput {
  lineNumber: number;
  description: string;
  amount: number;
  lineType?: SupplierCreditLineType;
  creditAccountCode: string;
}

export interface CreateSupplierCreditInput {
  businessId: string;
  supplierId: string;
  creditNumber: string;
  creditDate?: Date | string;
  notes?: string | null;
  createdById?: string | null;
  lines: CreateSupplierCreditLineInput[];
}

export async function createSupplierCredit(input: CreateSupplierCreditInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  const cleanNum = input.creditNumber.trim();
  if (!cleanNum) {
    throw new Error("Credit number is required");
  }
  if (!input.lines || input.lines.length === 0) {
    throw new Error("A supplier credit must contain at least one line item");
  }

  const supplier = await db.supplier.findFirst({
    where: { id: input.supplierId, businessId: input.businessId },
  });
  if (!supplier) {
    throw new Error("Supplier not found or belongs to another business tenant");
  }

  let totalPesewas = BigInt(0);
  const validatedLines = input.lines.map((line, idx) => {
    if (line.amount <= 0) {
      throw new Error(`Credit line ${line.lineNumber || idx + 1}: Amount must be positive`);
    }
    const validatedAccount = validateCreditOffsetAccountCode(line.creditAccountCode);
    const linePesewas = toPesewas(line.amount);
    totalPesewas += linePesewas;

    return {
      lineNumber: line.lineNumber || idx + 1,
      description: line.description.trim() || `Credit line ${idx + 1}`,
      amount: new Prisma.Decimal(Number(linePesewas) / 100),
      amountPesewas: linePesewas,
      lineType: line.lineType || SupplierCreditLineType.OPERATING_EXPENSE_REVERSAL,
      creditAccountCode: validatedAccount,
    };
  });

  const totalAmountDecimal = new Prisma.Decimal(Number(totalPesewas) / 100);

  return await db.supplierCredit.create({
    data: {
      businessId: input.businessId,
      supplierId: input.supplierId,
      creditNumber: cleanNum,
      creditDate: input.creditDate ? new Date(input.creditDate) : new Date(),
      totalAmount: totalAmountDecimal,
      totalAmountPesewas: totalPesewas,
      status: SupplierCreditStatus.DRAFT,
      notes: input.notes?.trim() || null,
      createdById: input.createdById || null,
      lines: {
        create: validatedLines,
      },
    },
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      supplier: true,
    },
  });
}

export interface PostSupplierCreditInput {
  businessId: string;
  creditId: string;
  userId: string;
}

export async function postSupplierCredit(input: PostSupplierCreditInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  return await db.$transaction(async (tx: any) => {
    // Shared credit-level advisory lock: synchronizes all posting, application, reversal and correction operations on this credit note
    const lockKey = `sup_crd:${input.businessId}:${input.creditId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const credit = await tx.supplierCredit.findFirst({
      where: { id: input.creditId.trim(), businessId: input.businessId },
      include: { lines: { orderBy: { lineNumber: "asc" } }, supplier: true },
    });

    if (!credit) {
      throw new Error("Supplier credit not found");
    }

    if (credit.status === SupplierCreditStatus.POSTED || credit.status === SupplierCreditStatus.PARTIALLY_APPLIED || credit.status === SupplierCreditStatus.FULLY_APPLIED) {
      return { credit, idempotentReplay: true };
    }

    if (credit.status !== SupplierCreditStatus.DRAFT) {
      throw new Error(`Cannot post credit with status ${credit.status}`);
    }

    const gate = await checkPostingCutoverEligibility(input.businessId);
    if (!gate.eligible) {
      throw new Error(gate.reason || "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved.");
    }

    const apAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: ACCOUNTS_PAYABLE_CODE, isActive: true },
    });
    if (!apAccount) {
      throw new Error(`Posting Accounts Error: Accounts Payable account (${ACCOUNTS_PAYABLE_CODE}) not found.`);
    }

    // Journal Entry: Debit Accounts Payable (2110) [reducing liability], Credit Expense/Asset lines
    const journalLines: any[] = [
      {
        accountId: apAccount.id,
        debit: credit.totalAmount.toNumber(),
        credit: 0,
        description: `Supplier Credit: ${credit.supplier.name} (#${credit.creditNumber})`,
      },
    ];

    for (const line of credit.lines) {
      const crAccount = await tx.account.findFirst({
        where: { businessId: input.businessId, code: line.creditAccountCode, isActive: true },
      });
      if (!crAccount) {
        throw new Error(`Posting Accounts Error: Credit offset account (${line.creditAccountCode}) not found.`);
      }

      journalLines.push({
        accountId: crAccount.id,
        debit: 0,
        credit: line.amount.toNumber(),
        description: line.description,
      });
    }

    const event = await createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.REVERSAL,
        sourceType: "SUPPLIER_CREDIT",
        sourceId: credit.id,
        idempotencyKey: `sup_crd_post_${credit.id}`,
        metadata: {
          creditId: credit.id,
          creditNumber: credit.creditNumber,
          totalAmountPesewas: credit.totalAmountPesewas.toString(),
        },
      },
      tx
    );

    const journal = await createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Supplier Credit Note: ${credit.supplier.name} (#${credit.creditNumber})`,
        transactionDate: credit.creditDate,
        eventId: event.id,
        postedById: input.userId,
        lines: journalLines,
      },
      tx
    );

    const posted = await tx.supplierCredit.update({
      where: { id: credit.id },
      data: {
        status: SupplierCreditStatus.POSTED,
        postedAt: new Date(),
        postedById: input.userId,
        journalEntryId: journal.id,
      },
      include: {
        lines: { orderBy: { lineNumber: "asc" } },
        supplier: true,
      },
    });

    return { credit: posted, idempotentReplay: false };
  });
}

export interface ApplySupplierCreditInput {
  businessId: string;
  creditId: string;
  invoiceId: string;
  amount: number;
  userId?: string | null;
}

export async function applySupplierCredit(input: ApplySupplierCreditInput, client?: any) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (input.amount <= 0) {
    throw new Error("Credit application amount must be positive");
  }

  const applyPesewas = toPesewas(input.amount);

  return await db.$transaction(async (tx: any) => {
    // Shared credit-level advisory lock: synchronizes applications, reversals, and corrections on this credit note
    const lockKey = `sup_crd:${input.businessId}:${input.creditId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const credit = await tx.supplierCredit.findFirst({
      where: { id: input.creditId.trim(), businessId: input.businessId },
    });
    if (!credit) {
      throw new Error("Supplier credit not found");
    }
    if (credit.status !== SupplierCreditStatus.POSTED && credit.status !== SupplierCreditStatus.PARTIALLY_APPLIED) {
      throw new Error(`Cannot apply credit with status ${credit.status}`);
    }

    const invoice = await tx.supplierInvoice.findFirst({
      where: { id: input.invoiceId.trim(), businessId: input.businessId },
    });
    if (!invoice) {
      throw new Error("Supplier invoice not found");
    }
    if (invoice.supplierId !== credit.supplierId) {
      throw new Error("Cross-Supplier Error: Credit note and invoice belong to different suppliers");
    }
    if (invoice.status !== SupplierInvoiceStatus.POSTED && invoice.status !== SupplierInvoiceStatus.PARTIALLY_PAID) {
      throw new Error(`Cannot apply credit to invoice with status ${invoice.status}`);
    }

    // Verify unapplied credit available
    const availableCreditPesewas = credit.totalAmountPesewas - credit.appliedAmountPesewas;
    if (applyPesewas > availableCreditPesewas) {
      throw new Error(
        `Overapplication Violation: Requested application (GH₵${Number(applyPesewas) / 100}) exceeds available credit balance (GH₵${Number(availableCreditPesewas) / 100}).`
      );
    }

    // Verify invoice unpaid balance
    const remainingInvoicePesewas = invoice.totalAmountPesewas - invoice.paidAmountPesewas - invoice.creditedAmountPesewas;
    if (applyPesewas > remainingInvoicePesewas) {
      throw new Error(
        `Overapplication Violation: Requested application (GH₵${Number(applyPesewas) / 100}) exceeds remaining invoice balance (GH₵${Number(remainingInvoicePesewas) / 100}).`
      );
    }

    // Rule C: Credit application against invoices is a SUBLEDGER-ONLY ZERO-GL OPERATION
    // Because posting the credit note already debited AP, applying it to an invoice does not generate a new GL journal.
    const applicationRecord = await tx.supplierCreditApplication.create({
      data: {
        businessId: input.businessId,
        creditId: credit.id,
        invoiceId: invoice.id,
        amount: new Prisma.Decimal(Number(applyPesewas) / 100),
        amountPesewas: applyPesewas,
      },
    });

    // Update credit balances
    const newAppliedCreditPesewas = credit.appliedAmountPesewas + applyPesewas;
    const isCreditFullyApplied = newAppliedCreditPesewas >= credit.totalAmountPesewas;

    await tx.supplierCredit.update({
      where: { id: credit.id },
      data: {
        appliedAmount: new Prisma.Decimal(Number(newAppliedCreditPesewas) / 100),
        appliedAmountPesewas: newAppliedCreditPesewas,
        status: isCreditFullyApplied ? SupplierCreditStatus.FULLY_APPLIED : SupplierCreditStatus.PARTIALLY_APPLIED,
      },
    });

    // Update invoice balances
    const newCreditedInvoicePesewas = invoice.creditedAmountPesewas + applyPesewas;
    const isInvoiceSettled = invoice.paidAmountPesewas + newCreditedInvoicePesewas >= invoice.totalAmountPesewas;

    await tx.supplierInvoice.update({
      where: { id: invoice.id },
      data: {
        creditedAmount: new Prisma.Decimal(Number(newCreditedInvoicePesewas) / 100),
        creditedAmountPesewas: newCreditedInvoicePesewas,
        status: isInvoiceSettled ? SupplierInvoiceStatus.PAID : SupplierInvoiceStatus.PARTIALLY_PAID,
      },
    });

    return applicationRecord;
  });
}

export interface ReverseSupplierCreditApplicationInput {
  businessId: string;
  applicationId: string;
  userId: string;
  reason: string;
}

/**
 * Reverses a subledger credit application from an invoice.
 * APPEND-ONLY AUDIT POLICY:
 * Preserves the original application record permanently, marking status = REVERSED with reason, reversedById, reversedAt.
 * Subledger-only zero-GL operation: restores available credit balance on the credit note
 * and restores unpaid balance on the supplier invoice without altering General Ledger balances.
 * Prevents duplicate reversals.
 */
export async function reverseSupplierCreditApplication(
  input: ReverseSupplierCreditApplicationInput,
  client?: any
) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reason is required to reverse a credit application");
  }

  return await db.$transaction(async (tx: any) => {
    const application = await tx.supplierCreditApplication.findFirst({
      where: { id: input.applicationId.trim(), businessId: input.businessId },
      include: { credit: true, invoice: true },
    });

    if (!application) {
      throw new Error("Credit application record not found");
    }

    if (application.status === SupplierCreditApplicationStatus.REVERSED) {
      throw new Error("Duplicate Reversal Error: This credit application has already been reversed");
    }

    if (application.status === SupplierCreditApplicationStatus.REALLOCATED) {
      throw new Error("Invalid Reversal Error: This credit application has been reallocated and cannot be reversed directly");
    }

    // Shared credit-level advisory lock: synchronizes applications, reversals, and corrections on this credit note
    const lockKey = `sup_crd:${input.businessId}:${application.creditId}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const credit = application.credit;
    const invoice = application.invoice;

    // 1. Roll back credit note applied amount
    const updatedAppliedCreditPesewas = credit.appliedAmountPesewas - application.amountPesewas;
    const updatedAppliedCreditDecimal = new Prisma.Decimal(Number(updatedAppliedCreditPesewas) / 100);

    let updatedCreditStatus: SupplierCreditStatus = SupplierCreditStatus.POSTED;
    if (updatedAppliedCreditPesewas > BigInt(0)) {
      updatedCreditStatus = SupplierCreditStatus.PARTIALLY_APPLIED;
    }

    await tx.supplierCredit.update({
      where: { id: credit.id },
      data: {
        appliedAmount: updatedAppliedCreditDecimal,
        appliedAmountPesewas: updatedAppliedCreditPesewas,
        status: updatedCreditStatus,
      },
    });

    // 2. Roll back invoice credited amount
    const updatedCreditedInvoicePesewas = invoice.creditedAmountPesewas - application.amountPesewas;
    const updatedCreditedInvoiceDecimal = new Prisma.Decimal(Number(updatedCreditedInvoicePesewas) / 100);

    let updatedInvoiceStatus: SupplierInvoiceStatus = SupplierInvoiceStatus.POSTED;
    if (invoice.paidAmountPesewas > BigInt(0) || updatedCreditedInvoicePesewas > BigInt(0)) {
      updatedInvoiceStatus = SupplierInvoiceStatus.PARTIALLY_PAID;
    }

    await tx.supplierInvoice.update({
      where: { id: invoice.id },
      data: {
        creditedAmount: updatedCreditedInvoiceDecimal,
        creditedAmountPesewas: updatedCreditedInvoicePesewas,
        status: updatedInvoiceStatus,
      },
    });

    // 3. APPEND-ONLY: Preserve application record permanently by updating status to REVERSED
    const reversedApp = await tx.supplierCreditApplication.update({
      where: { id: application.id },
      data: {
        status: SupplierCreditApplicationStatus.REVERSED,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
      },
    });

    // 4. Create separate immutable SupplierCreditApplicationReversal event record
    const reversalEvent = await tx.supplierCreditApplicationReversal.create({
      data: {
        businessId: input.businessId,
        applicationId: application.id,
        creditId: credit.id,
        invoiceId: invoice.id,
        amount: application.amount,
        amountPesewas: application.amountPesewas,
        reason: input.reason.trim(),
        actorId: input.userId,
      },
    });

    return {
      success: true,
      reversalEvent,
      reversedApplication: reversedApp,
      restoredCreditPesewas: application.amountPesewas,
    };
  });
}

export interface CorrectSupplierCreditAllocationInput {
  businessId: string;
  applicationId: string;
  newInvoiceId: string;
  userId: string;
  reason: string;
}

/**
 * Corrects a credit allocation: reallocates credit from one invoice to another.
 * APPEND-ONLY AUDIT POLICY:
 * Preserves the original application permanently, marking status = REALLOCATED.
 * Creates a new target application record for the destination invoice.
 * Creates an immutable SupplierCreditAllocationCorrection audit event record capturing:
 * - businessId, creditId, sourceApplicationId, targetApplicationId
 * - originalInvoiceId, destinationInvoiceId, exact amount in pesewas
 * - actorId, reason, timestamp
 * Subledger-only zero-GL operation: atomic transfer of credit coverage without GL mutation.
 * Prevents duplicate corrections or correcting reversed applications.
 */
export async function correctSupplierCreditAllocation(
  input: CorrectSupplierCreditAllocationInput,
  client?: any
) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reason is required to correct a credit allocation");
  }

  return await db.$transaction(async (tx: any) => {
    const existingApp = await tx.supplierCreditApplication.findFirst({
      where: { id: input.applicationId.trim(), businessId: input.businessId },
      include: { credit: true, invoice: true },
    });

    if (!existingApp) {
      throw new Error("Existing credit application not found");
    }

    if (existingApp.status === SupplierCreditApplicationStatus.REVERSED) {
      throw new Error("Cannot reallocate a reversed credit application");
    }

    if (existingApp.status === SupplierCreditApplicationStatus.REALLOCATED) {
      throw new Error("Duplicate Correction Error: This credit application has already been reallocated");
    }

    if (existingApp.invoiceId === input.newInvoiceId.trim()) {
      throw new Error("Target invoice cannot be identical to source invoice in allocation correction");
    }

    // Shared credit-level advisory lock: synchronizes applications, reversals, and corrections on this credit note
    const lockKey = `sup_crd:${input.businessId}:${existingApp.creditId}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const credit = existingApp.credit;
    const oldInvoice = existingApp.invoice;

    const newInvoice = await tx.supplierInvoice.findFirst({
      where: { id: input.newInvoiceId.trim(), businessId: input.businessId },
    });
    if (!newInvoice) {
      throw new Error("Target supplier invoice not found");
    }
    if (newInvoice.supplierId !== credit.supplierId) {
      throw new Error("Cross-Supplier Error: Target invoice belongs to a different supplier");
    }
    if (newInvoice.status !== SupplierInvoiceStatus.POSTED && newInvoice.status !== SupplierInvoiceStatus.PARTIALLY_PAID) {
      throw new Error(`Cannot allocate credit to target invoice with status ${newInvoice.status}`);
    }

    const appPesewas = existingApp.amountPesewas;
    const targetRemainingPesewas = newInvoice.totalAmountPesewas - newInvoice.paidAmountPesewas - newInvoice.creditedAmountPesewas;
    if (appPesewas > targetRemainingPesewas) {
      throw new Error(
        `Overapplication Violation: Credit amount (GH₵${Number(appPesewas) / 100}) exceeds target invoice remaining balance (GH₵${Number(targetRemainingPesewas) / 100}).`
      );
    }

    // 1. Roll back old invoice
    const oldInvoiceCreditedPesewas = oldInvoice.creditedAmountPesewas - appPesewas;
    let oldInvoiceStatus: SupplierInvoiceStatus = SupplierInvoiceStatus.POSTED;
    if (oldInvoice.paidAmountPesewas > BigInt(0) || oldInvoiceCreditedPesewas > BigInt(0)) {
      oldInvoiceStatus = SupplierInvoiceStatus.PARTIALLY_PAID;
    }
    await tx.supplierInvoice.update({
      where: { id: oldInvoice.id },
      data: {
        creditedAmount: new Prisma.Decimal(Number(oldInvoiceCreditedPesewas) / 100),
        creditedAmountPesewas: oldInvoiceCreditedPesewas,
        status: oldInvoiceStatus,
      },
    });

    // 2. Apply to new invoice
    const newInvoiceCreditedPesewas = newInvoice.creditedAmountPesewas + appPesewas;
    const isNewSettled = newInvoice.paidAmountPesewas + newInvoiceCreditedPesewas >= newInvoice.totalAmountPesewas;
    await tx.supplierInvoice.update({
      where: { id: newInvoice.id },
      data: {
        creditedAmount: new Prisma.Decimal(Number(newInvoiceCreditedPesewas) / 100),
        creditedAmountPesewas: newInvoiceCreditedPesewas,
        status: isNewSettled ? SupplierInvoiceStatus.PAID : SupplierInvoiceStatus.PARTIALLY_PAID,
      },
    });

    // 3. Create new destination application (APPEND-ONLY)
    const newApplication = await tx.supplierCreditApplication.create({
      data: {
        businessId: input.businessId,
        creditId: credit.id,
        invoiceId: newInvoice.id,
        amount: existingApp.amount,
        amountPesewas: appPesewas,
        status: SupplierCreditApplicationStatus.APPLIED,
        reallocatedFromId: existingApp.id,
      },
    });

    // 4. Mark existing application as REALLOCATED with pointer to new application
    await tx.supplierCreditApplication.update({
      where: { id: existingApp.id },
      data: {
        status: SupplierCreditApplicationStatus.REALLOCATED,
        reallocatedToId: newApplication.id,
      },
    });

    // 5. Create immutable audit event record
    const correctionEvent = await tx.supplierCreditAllocationCorrection.create({
      data: {
        businessId: input.businessId,
        creditId: credit.id,
        sourceApplicationId: existingApp.id,
        targetApplicationId: newApplication.id,
        originalInvoiceId: oldInvoice.id,
        destinationInvoiceId: newInvoice.id,
        amount: existingApp.amount,
        amountPesewas: appPesewas,
        reason: input.reason.trim(),
        actorId: input.userId,
      },
    });

    return {
      correctionEvent,
      sourceApplication: existingApp,
      targetApplication: newApplication,
    };
  });
}

export interface ReverseSupplierCreditInput {
  businessId: string;
  creditId: string;
  userId: string;
  reason: string;
}

/**
 * Reverses a POSTED supplier credit note.
 * Inverts the GL journal (Credits Accounts Payable 2110, Debits the original offset accounts).
 * Rule B & C: Credit note reversal requires that active credit applications be reversed first.
 */
export async function reverseSupplierCredit(
  input: ReverseSupplierCreditInput,
  client?: any
) {
  const db = client || prisma;
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || input.reason.trim() === "") {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await db.$transaction(async (tx: any) => {
    // Shared credit-level advisory lock: synchronizes all posting, application, reversal and correction operations on this credit note
    const lockKey = `sup_crd:${input.businessId}:${input.creditId.trim()}`;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const credit = await tx.supplierCredit.findFirst({
      where: { id: input.creditId.trim(), businessId: input.businessId },
      include: {
        applications: {
          where: { status: SupplierCreditApplicationStatus.APPLIED },
        },
      },
    });

    if (!credit) {
      throw new Error("Supplier credit note not found");
    }

    if (credit.status === SupplierCreditStatus.REVERSED) {
      throw new Error("Duplicate Reversal Error: This supplier credit note has already been reversed");
    }

    if (credit.status !== SupplierCreditStatus.POSTED) {
      throw new Error(
        `Financial Integrity Error: Cannot reverse credit note with status ${credit.status}. Active credit applications must be reversed first before reversing the credit note.`
      );
    }

    if (credit.appliedAmountPesewas > BigInt(0) || credit.applications.length > 0) {
      throw new Error(
        "Financial Integrity Error: Cannot reverse credit note while active applications remain on supplier invoices. Reverse credit applications first."
      );
    }

    // Invert GL Journal
    let reversalJournalId: string | null = null;
    if (credit.journalEntryId) {
      const reversedJournal = await reverseJournalTransaction(
        {
          businessId: input.businessId,
          transactionId: credit.journalEntryId,
          reason: input.reason.trim(),
          reversedById: input.userId,
        },
        tx
      );
      reversalJournalId = reversedJournal.id;
    }

    // Create compensating credit audit trace record
    const compensating = await tx.supplierCredit.create({
      data: {
        businessId: input.businessId,
        supplierId: credit.supplierId,
        creditNumber: `[REV] ${credit.creditNumber}`,
        creditDate: new Date(),
        totalAmount: new Prisma.Decimal(0),
        totalAmountPesewas: BigInt(0),
        status: SupplierCreditStatus.REVERSED,
        notes: `Compensating audit trace reference for Credit Note #${credit.id}. Reason: ${input.reason.trim()}`,
        createdById: input.userId,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
      },
    });

    // Mark original as REVERSED
    const updatedOriginal = await tx.supplierCredit.update({
      where: { id: credit.id },
      data: {
        status: SupplierCreditStatus.REVERSED,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
        compensatingCreditId: compensating.id,
      },
    });

    return { original: updatedOriginal, compensating };
  });
}
