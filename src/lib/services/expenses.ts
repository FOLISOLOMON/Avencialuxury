import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import { ExpenseCategory, Prisma } from "@prisma/client";
import { createNotification } from "./notifications";
import { automationEngine } from "@/lib/automation/engine";
import { BusinessEventType } from "@/lib/automation/events";
import { logAudit } from "./audit";

export interface CreateExpenseInput {
  businessId: string;
  batchId?: string | null;
  category: ExpenseCategory;
  description: string;
  amount: number;
  expenseDate?: Date | null;
  notes?: string | null;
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
}

export interface VoidExpenseInput {
  id: string;
  businessId: string;
  userId?: string | null;
  reason: string;
}

export async function createExpense(input: CreateExpenseInput) {
  await ensureDefaultBusiness(input.businessId);

  if (!input.description || input.description.trim() === "") {
    throw new Error("Expense description is required");
  }
  if (input.amount <= 0) {
    throw new Error("Expense amount must be greater than zero");
  }

  const expense = await prisma.expense.create({
    data: {
      businessId: input.businessId,
      batchId: input.batchId || null,
      category: input.category,
      description: input.description.trim(),
      amount: new Prisma.Decimal(input.amount),
      expenseDate: input.expenseDate || new Date(),
      notes: input.notes?.trim() || null,
    },
  });

  try {
    const isLarge = input.amount >= 1000;
    await createNotification({
      businessId: input.businessId,
      type: isLarge ? "LARGE_EXPENSE" : "EXPENSE_CREATED",
      category: "FINANCE",
      severity: isLarge ? "WARNING" : "INFO",
      title: isLarge ? "Large Expense Logged" : "Expense Logged",
      message: `${isLarge ? "Large expense" : "Expense"} of GH₵${input.amount.toFixed(2)} logged for "${expense.description}" (${expense.category}).`,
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
        category: expense.category,
        description: expense.description,
        batchId: expense.batchId,
      },
    });

    if (isLarge) {
      automationEngine.emit({
        eventType: BusinessEventType.LARGE_EXPENSE_DETECTED,
        businessId: input.businessId,
        entityType: "EXPENSE",
        entityId: expense.id,
        dedupeKey: `LARGE_EXPENSE_DETECTED:${expense.id}`,
        metadata: {
          amount: input.amount,
          category: expense.category,
          description: expense.description,
          batchId: expense.batchId,
        },
      });
    }
  } catch (err) {
    console.error("Failed to trigger expense notification/event:", err);
  }

  return expense;
}

export async function getExpenses(businessId: string, category?: ExpenseCategory) {
  await ensureDefaultBusiness(businessId);

  const where: Prisma.ExpenseWhereInput = { businessId };
  if (category) {
    where.category = category;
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
 * Auditable Owner-Only Expense Correction.
 * Preserves previous amount/description in notes & AuditLog while updating the record.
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

  if (existing.description.startsWith("[VOIDED]") || existing.notes?.includes("[VOIDED:")) {
    throw new Error("Voided expenses cannot be edited");
  }

  const previousAmount = existing.amount.toNumber();
  const newAmount =
    input.amount !== undefined && input.amount !== null
      ? Math.round(Number(input.amount) * 100) / 100
      : previousAmount;

  if (isNaN(newAmount) || newAmount <= 0) {
    throw new Error("Corrected expense amount must be greater than zero (use Void Expense to cancel an erroneous entry)");
  }

  const newDescription =
    input.description !== undefined ? input.description.trim() : existing.description;
  if (!newDescription) {
    throw new Error("Expense description cannot be empty");
  }

  const newCategory = input.category || existing.category;
  const newBatchId =
    input.batchId !== undefined ? (input.batchId ? input.batchId.trim() : null) : existing.batchId;

  if (newBatchId) {
    const batchExists = await prisma.batch.findFirst({
      where: { id: newBatchId, businessId: input.businessId },
      select: { id: true },
    });
    if (!batchExists) {
      throw new Error("Linked batch not found for this business");
    }
  }

  const auditStamp = `[CORRECTED ${new Date().toISOString().slice(0, 10)}: ${input.reason.trim()} | Prev: GH₵${previousAmount.toFixed(2)} "${existing.description}"]`;
  const baseNotes = input.notes !== undefined ? (input.notes?.trim() || "") : (existing.notes || "");
  const updatedNotes = `${baseNotes} ${auditStamp}`.trim();

  const updated = await prisma.expense.update({
    where: { id: existing.id },
    data: {
      category: newCategory,
      description: newDescription,
      amount: new Prisma.Decimal(newAmount),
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
        batchId: existing.batchId,
        expenseDate: existing.expenseDate,
      },
      updated: {
        amount: newAmount,
        category: newCategory,
        description: newDescription,
        batchId: newBatchId,
        expenseDate: updated.expenseDate,
      },
    },
  });

  return updated;
}

/**
 * Auditable Owner-Only Expense Voiding.
 * Preserves the historical row in PostgreSQL with amount = 0 and a [VOIDED] audit stamp
 * instead of silently erasing the financial record.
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
      description: updatedDescription,
      notes: updatedNotes,
      batchId: null, // Detach from batch so voided expense never distorts batch metadata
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
    details: {
      reason: input.reason.trim(),
      originalAmount,
      originalCategory: existing.category,
      originalDescription: existing.description,
      originalBatchId: existing.batchId,
    },
  });

  return voided;
}
