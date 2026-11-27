import { NextResponse } from "next/server";
import {
  createExpense,
  getExpenses,
  updateExpense,
  cancelExpense,
  postExpense,
  reverseExpense,
  voidExpense,
} from "@/lib/services/expenses";
import { ExpenseCategory, ExpenseStatus } from "@prisma/client";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

const VALID_EXPENSE_CATEGORIES = new Set(Object.values(ExpenseCategory));
const VALID_EXPENSE_STATUSES = new Set(Object.values(ExpenseStatus));

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category") as any;
    const status = searchParams.get("status") as any;

    const expenses = await getExpenses(
      auth!.businessId,
      category && VALID_EXPENSE_CATEGORIES.has(category) ? category : undefined,
      status && VALID_EXPENSE_STATUSES.has(status) ? status : undefined
    );
    return NextResponse.json({ success: true, data: serializePlainObject(expenses) });
  } catch (error: any) {
    console.error("GET /api/expenses error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch expenses" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    // Support sub-actions if requested via body.action (post / cancel / reverse)
    if (body.action === "POST") {
      if (!body.id || typeof body.id !== "string") {
        return NextResponse.json({ success: false, error: "Expense ID is required for posting" }, { status: 400 });
      }
      const posted = await postExpense({
        id: body.id.trim(),
        businessId: auth!.businessId,
        userId: auth!.user.id,
        tenderCode: body.tenderCode ? String(body.tenderCode).trim() : undefined,
      });
      return NextResponse.json({ success: true, data: serializePlainObject(posted) });
    }

    if (body.action === "CANCEL") {
      if (!body.id || !body.reason) {
        return NextResponse.json({ success: false, error: "Expense ID and reason required for cancellation" }, { status: 400 });
      }
      const cancelled = await cancelExpense({
        id: String(body.id).trim(),
        businessId: auth!.businessId,
        userId: auth!.user.id,
        reason: String(body.reason).trim(),
      });
      return NextResponse.json({ success: true, data: serializePlainObject(cancelled) });
    }

    if (body.action === "REVERSE") {
      if (!body.id || !body.reason) {
        return NextResponse.json({ success: false, error: "Expense ID and reason required for reversal" }, { status: 400 });
      }
      const reversed = await reverseExpense({
        id: String(body.id).trim(),
        businessId: auth!.businessId,
        userId: auth!.user.id,
        reason: String(body.reason).trim(),
      });
      return NextResponse.json({ success: true, data: serializePlainObject(reversed) });
    }

    // Default: create new draft expense
    if (!body.description || typeof body.description !== "string" || !body.description.trim()) {
      return NextResponse.json({ success: false, error: "Expense description is required" }, { status: 400 });
    }

    const amount = parseFloat(body.amount);
    if (isNaN(amount) || amount <= 0) {
      return NextResponse.json({ success: false, error: "Expense amount must be a positive number (> 0)" }, { status: 400 });
    }

    const category = body.category || ExpenseCategory.OPERATIONS;
    if (!VALID_EXPENSE_CATEGORIES.has(category)) {
      return NextResponse.json({ success: false, error: `Invalid expense category. Must be one of: ${Array.from(VALID_EXPENSE_CATEGORIES).join(", ")}` }, { status: 400 });
    }

    let expenseDate: Date | undefined = undefined;
    if (body.expenseDate) {
      const parsedDate = new Date(body.expenseDate);
      if (isNaN(parsedDate.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid expense date format" }, { status: 400 });
      }
      expenseDate = parsedDate;
    }

    const expense = await createExpense({
      businessId: auth!.businessId,
      batchId: body.batchId ? String(body.batchId).trim() : undefined,
      category,
      description: body.description.trim(),
      amount,
      expenseDate,
      notes: body.notes ? String(body.notes).trim() : undefined,
      createdById: auth!.user.id,
      receiptUrl: body.receiptUrl ? String(body.receiptUrl).trim() : undefined,
      isManagerOverride: Boolean(body.isManagerOverride),
      overrideManagerId: body.overrideManagerId ? String(body.overrideManagerId).trim() : (body.isManagerOverride ? auth!.user.id : undefined),
      overrideReason: body.overrideReason ? String(body.overrideReason).trim() : undefined,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "EXPENSE_CREATED",
      entityType: "EXPENSE",
      entityId: expense.id,
      details: { amount, category, description: expense.description, status: expense.status },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(expense) });
  } catch (error: any) {
    console.error("POST /api/expenses error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to create expense" }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    const {
      id,
      reason,
      category,
      description,
      amount,
      expenseDate,
      batchId,
      notes,
      receiptUrl,
      isManagerOverride,
      overrideManagerId,
      overrideReason,
    } = body;

    if (!id || typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ success: false, error: "Expense ID is required" }, { status: 400 });
    }

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      return NextResponse.json({ success: false, error: "Correction reason is required" }, { status: 400 });
    }

    if (category && !VALID_EXPENSE_CATEGORIES.has(category)) {
      return NextResponse.json({ success: false, error: "Invalid expense category" }, { status: 400 });
    }

    let parsedAmount: number | undefined = undefined;
    if (amount !== undefined && amount !== null) {
      parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        return NextResponse.json({ success: false, error: "Expense amount must be a positive number (> 0)" }, { status: 400 });
      }
    }

    let parsedDate: Date | undefined = undefined;
    if (expenseDate) {
      parsedDate = new Date(expenseDate);
      if (isNaN(parsedDate.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid expense date format" }, { status: 400 });
      }
    }

    const updated = await updateExpense({
      id: id.trim(),
      businessId: auth!.businessId,
      userId: auth!.user.id,
      reason: reason.trim(),
      category,
      description: description !== undefined ? String(description).trim() : undefined,
      amount: parsedAmount,
      expenseDate: parsedDate,
      batchId: batchId !== undefined ? (batchId ? String(batchId).trim() : null) : undefined,
      notes: notes !== undefined ? (notes ? String(notes).trim() : null) : undefined,
      receiptUrl: receiptUrl !== undefined ? (receiptUrl ? String(receiptUrl).trim() : null) : undefined,
      isManagerOverride: isManagerOverride !== undefined ? Boolean(isManagerOverride) : undefined,
      overrideManagerId: overrideManagerId !== undefined ? (overrideManagerId ? String(overrideManagerId).trim() : null) : undefined,
      overrideReason: overrideReason !== undefined ? (overrideReason ? String(overrideReason).trim() : null) : undefined,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    console.error("PATCH /api/expenses error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to update expense" }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id") || undefined;
    let reason = searchParams.get("reason") || undefined;

    if (!id || !reason) {
      const body = await request.json().catch(() => ({}));
      id = id || body.id;
      reason = reason || body.reason;
    }

    if (!id || typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ success: false, error: "Expense ID is required" }, { status: 400 });
    }

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      return NextResponse.json({ success: false, error: "A void reason is required for financial accountability" }, { status: 400 });
    }

    const voided = await voidExpense({
      id: id.trim(),
      businessId: auth!.businessId,
      userId: auth!.user.id,
      reason: reason.trim(),
    });

    return NextResponse.json({ success: true, data: serializePlainObject(voided) });
  } catch (error: any) {
    console.error("DELETE /api/expenses error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to void expense" }, { status: 400 });
  }
}
