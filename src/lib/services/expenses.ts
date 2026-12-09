import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { ExpenseCategory, ExpenseStatus, Prisma, Role } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { logAudit } from "./audit";
import {
  createFinancialEvent,
  createJournalTransaction,
  reverseJournalTransaction,
  FinancialEventTypeEnum,
} from "./financial-core";

/**
 * Phase 2B.4 Stage 2: Operational Expense Categories to Standard COA Mapping
 *
 * Authoritative COA Verification (STANDARD_CHART_OF_ACCOUNTS in financial-core.ts):
 * - TRANSPORT -> 6110 (Expense: Transport & Customer Delivery | Category: EXPENSE | NormalBalance: DEBIT)
 * - DELIVERY  -> 6110 (Expense: Transport & Customer Delivery | Category: EXPENSE | NormalBalance: DEBIT)
 * - PACKAGING -> 6120 (Expense: Packaging & Supplies          | Category: EXPENSE | NormalBalance: DEBIT)
 * - MARKETING -> 6130 (Expense: Marketing & Influencers       | Category: EXPENSE | NormalBalance: DEBIT)
 * - OPERATIONS-> 6140 (Expense: Store Operations & Utilities  | Category: EXPENSE | NormalBalance: DEBIT)
 * - RESTOCKING-> Fails closed! Restocking inventory represents asset merchandise acquisition / landed costs,
 *                which must NOT be recognized as direct operational expense under COA 6140.
 * - OTHER     -> 6140 (Expense: Store Operations & Utilities  | Category: EXPENSE | NormalBalance: DEBIT)
 */
export function getExpenseAccountCode(category: ExpenseCategory): string {
  switch (category) {
    case "TRANSPORT":
    case "DELIVERY":
      return "6110";
    case "PACKAGING":
      return "6120";
    case "MARKETING":
      return "6130";
    case "OPERATIONS":
    case "OTHER":
      return "6140";
    case "RESTOCKING":
      throw new Error(
        "COA Policy Violation: RESTOCKING inventory represents asset acquisition / landed cost and cannot be recognized as a direct operational expense under COA 6140. Landed cost allocation is reserved for Stage 4."
      );
    default: {
      const exhaustiveCheck: never = category;
      throw new Error(`Unmapped expense category: ${exhaustiveCheck}`);
    }
  }
}

/**
 * Validates whether a tender account code is supported for operational expense cash settlements.
 * Permitted settlement tender codes from COA:
 * - 1110: Asset: Cash Drawer (Store Till)
 * - 1120: Asset: Mobile Money Wallet (Merchant)
 * - 1130: Asset: Commercial Bank (Operating)
 */
export function validateExpenseTenderCode(code: string): string {
  const cleanCode = code.trim();
  if (cleanCode === "1110" || cleanCode === "1120" || cleanCode === "1130") {
    return cleanCode;
  }
  throw new Error(
    `COA Settlement Error: Tender account code '${cleanCode}' is not an authorized cash settlement account for operational expenses. Permitted codes: 1110 (Cash Drawer), 1120 (Mobile Money Wallet), 1130 (Bank Operating).`
  );
}

/**
 * Receipt Enforcement Rule:
 * Mandatory when amountPesewas > 100,000 (strictly greater than GH₵1,000.00).
 * GH₵1,000.00 (100,000 pesewas) -> false (not mandatory).
 * GH₵1,000.01 (100,001 pesewas) -> true (mandatory).
 */
export function isReceiptMandatory(amountPesewas: bigint): boolean {
  return amountPesewas > BigInt(100000);
}

/**
 * Converts decimal/number amount to integer pesewas safely.
 */
export function toPesewas(amount: number | Prisma.Decimal): bigint {
  const num = typeof amount === "number" ? amount : amount.toNumber();
  return BigInt(Math.round(num * 100));
}

export interface CreateExpenseInput {
  businessId: string;
  batchId?: string | null;
  category: ExpenseCategory;
  description: string;
  amount: number;
  expenseDate?: Date | null;
  notes?: string | null;
  createdById?: string | null;
  receiptUrl?: string | null;
  isManagerOverride?: boolean;
  overrideManagerId?: string | null;
  overrideReason?: string | null;
}

export interface UpdateExpenseInput {
  id: string;
  businessId: string;
  userId?: string | null;
  reason: string;
  category?: ExpenseCategory;
  description?: string;
  amount?: number;
  expenseDate?: Date | null;
  batchId?: string | null;
  notes?: string | null;
  receiptUrl?: string | null;
  isManagerOverride?: boolean;
  overrideManagerId?: string | null;
  overrideReason?: string | null;
}

export interface PostExpenseInput {
  id: string;
  businessId: string;
  userId: string;
  tenderCode?: string; // Tender account code (e.g. 1110, 1120, 1130)
}

export interface CancelExpenseInput {
  id: string;
  businessId: string;
  userId: string;
  reason: string;
}

export interface ReverseExpenseInput {
  id: string;
  businessId: string;
  userId: string;
  reason: string;
}

export interface VoidExpenseInput {
  id: string;
  businessId: string;
  userId?: string | null;
  reason: string;
}

/**
 * Creates a DRAFT expense with strict receipt and integer pesewa enforcement.
 */
export async function createExpense(input: CreateExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.description || input.description.trim() === "") {
    throw new Error("Expense description is required");
  }
  if (input.amount <= 0) {
    throw new Error("Expense amount must be greater than zero");
  }

  const amountPesewas = toPesewas(input.amount);
  const receiptRequired = isReceiptMandatory(amountPesewas);

  // Validate receipt requirement on server
  const cleanReceiptUrl = input.receiptUrl?.trim() || null;
  const isOverride = Boolean(input.isManagerOverride);

  if (receiptRequired && !cleanReceiptUrl && !isOverride) {
    throw new Error(
      "Receipt attachment is mandatory for expenses strictly greater than GH₵1,000.00 unless an authorized manager override is provided."
    );
  }

  // Validate manager override if claimed
  let verifiedOverrideManagerId: string | null = null;
  let verifiedOverrideReason: string | null = null;
  let verifiedOverrideTimestamp: Date | null = null;

  if (isOverride) {
    if (!input.overrideManagerId || !input.overrideManagerId.trim()) {
      throw new Error("Manager identity is required for receipt override");
    }
    if (!input.overrideReason || !input.overrideReason.trim()) {
      throw new Error("An auditable reason is required for receipt override");
    }

    // Verify manager role in database
    const manager = await prisma.user.findFirst({
      where: {
        id: input.overrideManagerId.trim(),
        businessId: input.businessId,
        role: Role.OWNER,
        isActive: true,
      },
    });

    if (!manager) {
      throw new Error("Unauthorized manager override: user does not hold an active manager/owner role");
    }

    verifiedOverrideManagerId = manager.id;
    verifiedOverrideReason = input.overrideReason.trim();
    verifiedOverrideTimestamp = new Date();
  }

  const expense = await prisma.expense.create({
    data: {
      businessId: input.businessId,
      batchId: input.batchId || null,
      category: input.category,
      description: input.description.trim(),
      amount: new Prisma.Decimal(input.amount),
      amountPesewas,
      status: ExpenseStatus.DRAFT,
      receiptUrl: cleanReceiptUrl,
      receiptRequired,
      isManagerOverride: isOverride,
      overrideManagerId: verifiedOverrideManagerId,
      overrideReason: verifiedOverrideReason,
      overrideTimestamp: verifiedOverrideTimestamp,
      createdById: input.createdById || null,
      expenseDate: input.expenseDate || new Date(),
      notes: input.notes?.trim() || null,
    },
    include: {
      batch: { select: { id: true, reference: true } },
    },
  });

  try {
    const isLarge = amountPesewas > BigInt(100000);
    await createNotification({
      businessId: input.businessId,
      type: isLarge ? "LARGE_EXPENSE" : "EXPENSE_CREATED",
      category: "FINANCE",
      severity: isLarge ? "WARNING" : "INFO",
      title: isLarge ? "Large Expense Draft Logged" : "Expense Draft Logged",
      message: `${isLarge ? "Large expense" : "Expense"} draft of GH₵${input.amount.toFixed(2)} logged for "${expense.description}" (${expense.category}).`,
      actionLabel: "View Expenses",
      actionUrl: "/expenses",
      entityType: "EXPENSE",
      entityId: expense.id,
    });

    automationEngine.emit({
      eventType: BusinessEventType.EXPENSE_CREATED,
      businessId: input.businessId,
      entityType: "EXPENSE",
      entityId: expense.id,
      dedupeKey: `EXPENSE_CREATED:${expense.id}`,
      metadata: {
        amount: input.amount,
        amountPesewas: amountPesewas.toString(),
        category: expense.category,
        description: expense.description,
        batchId: expense.batchId,
        status: expense.status,
      },
    });
  } catch (err) {
    console.error("Failed to trigger expense notification/event:", err);
  }

  return expense;
}

export async function getExpenses(businessId: string, category?: ExpenseCategory, status?: ExpenseStatus) {
  await ensureDefaultBusiness(businessId);

  const where: Prisma.ExpenseWhereInput = { businessId };
  if (category) {
    where.category = category;
  }
  if (status) {
    where.status = status;
  }

  return await prisma.expense.findMany({
    where,
    orderBy: { expenseDate: "desc" },
    include: {
      batch: {
        select: {
          id: true,
          reference: true,
        },
      },
    },
  });
}

/**
 * Updates a DRAFT expense.
 * Invariant: POSTED or CANCELLED or REVERSED expenses cannot be edited.
 */
export async function updateExpense(input: UpdateExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.id || !input.id.trim()) {
    throw new Error("Expense ID is required");
  }
  if (!input.reason || !input.reason.trim()) {
    throw new Error("A correction reason is required for audit accountability");
  }

  const existing = await prisma.expense.findFirst({
    where: { id: input.id.trim(), businessId: input.businessId },
  });

  if (!existing) {
    throw new Error("Expense record not found");
  }

  if (existing.status === ExpenseStatus.POSTED) {
    throw new Error(
      "Financial Integrity Violation: Posted expenses are immutable and cannot be edited. Create an authorized compensating reversal entry instead."
    );
  }

  if (existing.status === ExpenseStatus.CANCELLED || existing.status === ExpenseStatus.REVERSED) {
    throw new Error(`Cannot edit an expense in ${existing.status} status.`);
  }

  if (existing.description.startsWith("[VOIDED]") || existing.notes?.includes("[VOIDED:")) {
    throw new Error("Voided expenses cannot be edited");
  }

  const previousAmount = existing.amount.toNumber();
  const newAmount =
    input.amount !== undefined && input.amount !== null
      ? Math.round(Number(input.amount) * 100) / 100
      : previousAmount;

  if (isNaN(newAmount) || newAmount <= 0) {
    throw new Error("Expense amount must be greater than zero");
  }

  const amountPesewas = toPesewas(newAmount);
  const receiptRequired = isReceiptMandatory(amountPesewas);

  const cleanReceiptUrl =
    input.receiptUrl !== undefined ? (input.receiptUrl?.trim() || null) : existing.receiptUrl;
  const isOverride =
    input.isManagerOverride !== undefined ? Boolean(input.isManagerOverride) : existing.isManagerOverride;

  if (receiptRequired && !cleanReceiptUrl && !isOverride) {
    throw new Error(
      "Receipt attachment is mandatory for expenses strictly greater than GH₵1,000.00 unless an authorized manager override is provided."
    );
  }

  let verifiedOverrideManagerId = existing.overrideManagerId;
  let verifiedOverrideReason = existing.overrideReason;
  let verifiedOverrideTimestamp = existing.overrideTimestamp;

  if (input.isManagerOverride) {
    if (!input.overrideManagerId || !input.overrideManagerId.trim()) {
      throw new Error("Manager identity is required for receipt override");
    }
    if (!input.overrideReason || !input.overrideReason.trim()) {
      throw new Error("An auditable reason is required for receipt override");
    }

    const manager = await prisma.user.findFirst({
      where: {
        id: input.overrideManagerId.trim(),
        businessId: input.businessId,
        role: Role.OWNER,
        isActive: true,
      },
    });

    if (!manager) {
      throw new Error("Unauthorized manager override: user does not hold an active manager/owner role");
    }

    verifiedOverrideManagerId = manager.id;
    verifiedOverrideReason = input.overrideReason.trim();
    verifiedOverrideTimestamp = new Date();
  }

  const newDescription =
    input.description !== undefined ? input.description.trim() : existing.description;
  if (!newDescription) {
    throw new Error("Expense description cannot be empty");
  }

  const newCategory = input.category || existing.category;
  const newBatchId =
    input.batchId !== undefined ? (input.batchId ? input.batchId.trim() : null) : existing.batchId;

  const auditStamp = `[EDITED ${new Date().toISOString().slice(0, 10)}: ${input.reason.trim()} | Prev: GH₵${previousAmount.toFixed(2)} "${existing.description}"]`;
  const baseNotes = input.notes !== undefined ? (input.notes?.trim() || "") : (existing.notes || "");
  const updatedNotes = `${baseNotes} ${auditStamp}`.trim();

  const updated = await prisma.expense.update({
    where: { id: existing.id },
    data: {
      category: newCategory,
      description: newDescription,
      amount: new Prisma.Decimal(newAmount),
      amountPesewas,
      receiptUrl: cleanReceiptUrl,
      receiptRequired,
      isManagerOverride: isOverride,
      overrideManagerId: verifiedOverrideManagerId,
      overrideReason: verifiedOverrideReason,
      overrideTimestamp: verifiedOverrideTimestamp,
      expenseDate: input.expenseDate || existing.expenseDate,
      batchId: newBatchId,
      notes: updatedNotes,
    },
    include: {
      batch: { select: { id: true, reference: true } },
    },
  });

  await logAudit({
    businessId: input.businessId,
    userId: input.userId || null,
    action: "EXPENSE_CORRECTED",
    entityType: "EXPENSE",
    entityId: existing.id,
    details: {
      reason: input.reason.trim(),
      previous: {
        amount: previousAmount,
        category: existing.category,
        description: existing.description,
      },
      updated: {
        amount: newAmount,
        category: newCategory,
        description: newDescription,
      },
    },
  });

  return updated;
}

/**
 * Cancels a DRAFT expense. Draft edits/cancellations create zero GL entries.
 */
export async function cancelExpense(input: CancelExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.id || !input.id.trim()) {
    throw new Error("Expense ID is required");
  }
  if (!input.reason || !input.reason.trim()) {
    throw new Error("A cancellation reason is required");
  }

  const existing = await prisma.expense.findFirst({
    where: { id: input.id.trim(), businessId: input.businessId },
  });

  if (!existing) {
    throw new Error("Expense record not found");
  }

  if (existing.status !== ExpenseStatus.DRAFT) {
    throw new Error(`Only DRAFT expenses can be cancelled. Current status is ${existing.status}.`);
  }

  const cancelled = await prisma.expense.update({
    where: { id: existing.id },
    data: {
      status: ExpenseStatus.CANCELLED,
      notes: `[CANCELLED ${new Date().toISOString().slice(0, 10)}: ${input.reason.trim()}] ${existing.notes || ""}`.trim(),
    },
  });

  await logAudit({
    businessId: input.businessId,
    userId: input.userId,
    action: "EXPENSE_CANCELLED",
    entityType: "EXPENSE",
    entityId: existing.id,
    details: { reason: input.reason.trim() },
  });

  return cancelled;
}

/**
 * Validates whether general ledger posting is authorized for the business.
 * Fail-Closed Cutover Gate:
 * In accordance with Policy D-03, because no official ledger cutover timestamp
 * has been approved, actual general ledger posting must remain blocked.
 */
export interface CutoverSettingClient {
  setting: {
    findFirst: (args: {
      where: { businessId: string };
      select: { id: true; cutoverActivatedAt: true };
    }) => Promise<{ id: string; cutoverActivatedAt: Date | null } | null>;
  };
}

export async function checkPostingCutoverEligibility(
  businessId: string,
  client?: CutoverSettingClient | unknown
): Promise<{
  eligible: boolean;
  cutoverDate: Date | null;
  reason?: string;
}> {
  const cleanBusinessId = typeof businessId === "string" ? businessId.trim() : "";
  if (!cleanBusinessId) {
    return {
      eligible: false,
      cutoverDate: null,
      reason:
        "ERR_CUTOVER_NOT_APPROVED: Missing businessId for general ledger cutover eligibility check.",
    };
  }

  const db = (client || prisma) as CutoverSettingClient;
  if (!db || !db.setting || typeof db.setting.findFirst !== "function") {
    return {
      eligible: false,
      cutoverDate: null,
      reason:
        "ERR_CUTOVER_NOT_APPROVED: Cutover eligibility check failed closed because Setting client is unavailable.",
    };
  }

  try {
    const setting = await db.setting.findFirst({
      where: { businessId: cleanBusinessId },
      select: { id: true, cutoverActivatedAt: true },
    });

    const cutoverAt = setting?.cutoverActivatedAt ?? null;
    if (!(cutoverAt instanceof Date) || Number.isNaN(cutoverAt.getTime())) {
      return {
        eligible: false,
        cutoverDate: null,
        reason:
          "ERR_CUTOVER_NOT_APPROVED: Official general ledger cutover date has not been approved by the Product Owner and Accountant. Actual ledger posting remains strictly blocked.",
      };
    }

    return {
      eligible: true,
      cutoverDate: cutoverAt,
    };
  } catch {
    return {
      eligible: false,
      cutoverDate: null,
      reason:
        "ERR_CUTOVER_NOT_APPROVED: Cutover eligibility check failed closed due to database or state error.",
    };
  }
}

/**
 * Posts an approved DRAFT expense.
 * Strictly gated by checkPostingCutoverEligibility.
 */
export async function postExpense(input: PostExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  return await prisma.$transaction(async (tx) => {
    // Acquire PostgreSQL advisory lock on expense to serialize concurrent posting requests
    const lockKey = `exp_post:${input.businessId}:${input.id.trim()}`;
    if (typeof (tx as any).$queryRaw === "function") {
      await (tx as any).$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const expense = await tx.expense.findFirst({
      where: { id: input.id.trim(), businessId: input.businessId },
    });

    if (!expense) {
      throw new Error("Expense record not found");
    }

    // Idempotent return if already posted
    if (expense.status === ExpenseStatus.POSTED) {
      return { expense, idempotentReplay: true };
    }

    if (expense.status !== ExpenseStatus.DRAFT) {
      throw new Error(`Cannot post expense with status ${expense.status}. Only DRAFT expenses can be posted.`);
    }

    // Validate receipt compliance before posting
    const cleanReceiptUrl = expense.receiptUrl?.trim() || null;
    if (expense.receiptRequired && !cleanReceiptUrl && !expense.isManagerOverride) {
      throw new Error("Cannot post expense: mandatory receipt is missing without an authorized manager override.");
    }

    // Check cutover gate
    const gate = await checkPostingCutoverEligibility(input.businessId);
    if (!gate.eligible) {
      throw new Error(gate.reason);
    }

    // If cutover is authorized, post double-entry journal transaction
    // Accounting Constraint (Issue 1 & 2):
    // Stage 2 operational expense ledger strictly supports immediate cash-settled outlays (Cash Till, MoMo, Bank).
    // It does not support accounts payable / unpaid supplier accruals (which are reserved for Stage 3 Supplier Invoices).
    // Validate tender account code strictly against supported cash/bank asset accounts in COA.
    const expenseAccountCode = getExpenseAccountCode(expense.category);
    const tenderCode = validateExpenseTenderCode(input.tenderCode || "1110"); // Default to Cash Drawer till 1110

    const debitAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: expenseAccountCode, isActive: true },
    });
    const creditAccount = await tx.account.findFirst({
      where: { businessId: input.businessId, code: tenderCode, isActive: true },
    });

    if (!debitAccount || !creditAccount) {
      throw new Error("Posting Accounts Error: Debit expense account or credit tender account not found/inactive.");
    }

    const event = await createFinancialEvent(
      {
        businessId: input.businessId,
        eventType: FinancialEventTypeEnum.EXPENSE_PAYMENT,
        sourceType: "EXPENSE",
        sourceId: expense.id,
        idempotencyKey: `exp_post_${expense.id}`,
        metadata: {
          expenseId: expense.id,
          amountPesewas: expense.amountPesewas.toString(),
          category: expense.category,
        },
      },
      tx
    );

    const journal = await createJournalTransaction(
      {
        businessId: input.businessId,
        description: `Operational Expense: ${expense.description}`,
        transactionDate: expense.expenseDate,
        eventId: event.id,
        postedById: input.userId,
        lines: [
          {
            accountId: debitAccount.id,
            debit: expense.amount.toNumber(),
            credit: 0,
            description: expense.description,
          },
          {
            accountId: creditAccount.id,
            debit: 0,
            credit: expense.amount.toNumber(),
            description: `Payment for ${expense.description}`,
          },
        ],
      },
      tx
    );

    const postedExpense = await tx.expense.update({
      where: { id: expense.id },
      data: {
        status: ExpenseStatus.POSTED,
        postedAt: new Date(),
        postedById: input.userId,
        journalEntryId: journal.id,
      },
    });

    return { expense: postedExpense, idempotentReplay: false };
  });
}

/**
 * Reverses a POSTED expense with an auditable compensating transaction.
 * Original posted expense is NEVER mutated or deleted.
 */
export async function reverseExpense(input: ReverseExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.reason || !input.reason.trim()) {
    throw new Error("A reversal reason is required for financial accountability");
  }

  return await prisma.$transaction(async (tx) => {
    // Acquire PostgreSQL advisory lock on expense to serialize concurrent reversal requests
    const lockKey = `exp_rev:${input.businessId}:${input.id.trim()}`;
    if (typeof (tx as any).$queryRaw === "function") {
      await (tx as any).$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
    } else {
      throw new Error("Transaction client does not support raw queries required for advisory locking");
    }

    const original = await tx.expense.findFirst({
      where: { id: input.id.trim(), businessId: input.businessId },
    });

    if (!original) {
      throw new Error("Expense record not found");
    }

    // Idempotent duplicate check
    if (original.status === ExpenseStatus.REVERSED) {
      throw new Error("Duplicate Reversal Error: This expense has already been reversed");
    }

    if (original.status !== ExpenseStatus.POSTED) {
      throw new Error(`Only POSTED expenses can be reversed. Current status is ${original.status}.`);
    }

    let reversalJournalId: string | null = null;

    // If an original journal entry exists, create a compensating inverted journal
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

    // Create an immutable compensating expense record with zeroed operational footprint
    // Accounting Constraint (Issue 3):
    // The compensating Expense record acts as an explicit, auditable trace link in the operational expense register.
    // Setting amount to 0 (and amountPesewas to 0) prevents duplicate financial expense recognition in OPEX reports
    // while the reverseJournalTransaction performs the authoritative general ledger balancing inversion.
    // Partial reversals are strictly prohibited; reversals are all-or-nothing compensating transactions.
    const compensating = await tx.expense.create({
      data: {
        businessId: input.businessId,
        category: original.category,
        description: `[COMPENSATING REVERSAL - AUDIT REFERENCE ONLY] ${original.description}`,
        amount: new Prisma.Decimal(0),
        amountPesewas: BigInt(0),
        expenseDate: new Date(),
        status: ExpenseStatus.REVERSED,
        createdById: input.userId,
        notes: `Compensating audit trace reference for Expense #${original.id}. Authoritative ledger reversal via Journal #${reversalJournalId || "N/A"}. Reason: ${input.reason.trim()}`,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
      },
    });

    // Mark original expense as REVERSED without altering original amounts, description or receipt
    const updatedOriginal = await tx.expense.update({
      where: { id: original.id },
      data: {
        status: ExpenseStatus.REVERSED,
        reversalReason: input.reason.trim(),
        reversedAt: new Date(),
        reversedById: input.userId,
        reversalJournalId,
        compensatingExpenseId: compensating.id,
      },
    });

    await logAudit({
      businessId: input.businessId,
      userId: input.userId,
      action: "EXPENSE_REVERSED",
      entityType: "EXPENSE",
      entityId: original.id,
      details: {
        reason: input.reason.trim(),
        originalAmount: original.amount.toNumber(),
        compensatingExpenseId: compensating.id,
      },
    });

    return {
      original: updatedOriginal,
      compensating,
    };
  });
}

/**
 * Backward-compatible auditable voiding for legacy unposted expenses.
 */
export async function voidExpense(input: VoidExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.id || !input.id.trim()) {
    throw new Error("Expense ID is required");
  }
  if (!input.reason || !input.reason.trim()) {
    throw new Error("A void reason is required for financial accountability");
  }

  const existing = await prisma.expense.findFirst({
    where: { id: input.id.trim(), businessId: input.businessId },
  });

  if (!existing) {
    throw new Error("Expense record not found");
  }

  if (existing.status === ExpenseStatus.POSTED) {
    throw new Error(
      "Financial Integrity Error: Posted expenses cannot be voided directly. Use reverseExpense() to create a compensating financial entry."
    );
  }

  if (existing.description.startsWith("[VOIDED]") || existing.notes?.includes("[VOIDED:")) {
    throw new Error("This expense has already been voided");
  }

  const originalAmount = existing.amount.toNumber();
  const voidStamp = `[VOIDED ${new Date().toISOString().slice(0, 10)}: ${input.reason.trim()} | Original: GH₵${originalAmount.toFixed(2)}]`;
  const updatedNotes = `${voidStamp} ${existing.notes || ""}`.trim();
  const updatedDescription = existing.description.startsWith("[VOIDED]")
    ? existing.description
    : `[VOIDED] ${existing.description}`;

  const voided = await prisma.expense.update({
    where: { id: existing.id },
    data: {
      amount: new Prisma.Decimal(0),
      amountPesewas: BigInt(0),
      status: ExpenseStatus.CANCELLED,
      description: updatedDescription,
      notes: updatedNotes,
      batchId: null,
    },
    include: {
      batch: { select: { id: true, reference: true } },
    },
  });

  await logAudit({
    businessId: input.businessId,
    userId: input.userId || null,
    action: "EXPENSE_VOIDED",
    entityType: "EXPENSE",
    entityId: existing.id,
    details: { reason: input.reason.trim(), originalAmount },
  });

  return voided;
}
