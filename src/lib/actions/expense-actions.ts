"use server";

import { revalidatePath } from "next/cache";
import { createExpenseSchema } from "@/lib/validation/schemas";
import {
  createExpense,
  getExpenses,
  updateExpense,
  cancelExpense,
  postExpense,
  reverseExpense,
  voidExpense,
  CreateExpenseInput,
  UpdateExpenseInput,
} from "@/lib/services/expenses";
import { ExpenseCategory, ExpenseStatus } from "@prisma/client";
import { requireServerActionAuth } from "@/lib/auth/session";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function createExpenseAction(input: CreateExpenseInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = createExpenseSchema.parse({
      ...input,
      businessId: auth.businessId,
      createdById: auth.user.id,
    });
    const expense = await createExpense(validatedData);

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
    revalidatePath("/batches");

    return { success: true, data: expense };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to record expense" };
  }
}

export async function getExpensesAction(
  businessId?: string,
  category?: ExpenseCategory,
  status?: ExpenseStatus
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const expenses = await getExpenses(auth.businessId, category, status);
    return { success: true, data: expenses };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch expenses" };
  }
}

export async function updateExpenseAction(
  input: Omit<UpdateExpenseInput, "businessId" | "userId">
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const updated = await updateExpense({
      ...input,
      businessId: auth.businessId,
      userId: auth.user.id,
    });

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
    revalidatePath("/batches");
    revalidatePath("/profit");

    return { success: true, data: updated };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to correct expense" };
  }
}

export async function cancelExpenseAction(
  id: string,
  reason: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const cancelled = await cancelExpense({
      id,
      businessId: auth.businessId,
      userId: auth.user.id,
      reason,
    });

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: cancelled };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to cancel expense" };
  }
}

export async function postExpenseAction(
  id: string,
  tenderCode?: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const result = await postExpense({
      id,
      businessId: auth.businessId,
      userId: auth.user.id,
      tenderCode,
    });

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: result.expense };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to post expense" };
  }
}

export async function reverseExpenseAction(
  id: string,
  reason: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const result = await reverseExpense({
      id,
      businessId: auth.businessId,
      userId: auth.user.id,
      reason,
    });

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: result.original };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to reverse expense" };
  }
}

export async function voidExpenseAction(
  id: string,
  reason: string
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const voided = await voidExpense({
      id,
      businessId: auth.businessId,
      userId: auth.user.id,
      reason,
    });

    revalidatePath("/expenses");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
    revalidatePath("/batches");
    revalidatePath("/profit");

    return { success: true, data: voided };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to void expense" };
  }
}
