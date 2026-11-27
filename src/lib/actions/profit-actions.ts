"use server";

import { revalidatePath } from "next/cache";
import { allocateProfitSchema, allocateProfit503020Schema } from "@/lib/validation/schemas";
import {
  allocateProfit,
  allocateProfit50_30_20,
  getFinancialSummary,
  CreateAllocationInput,
  Allocate503020Input,
} from "@/lib/services/profit";
import { requireServerActionAuth } from "@/lib/auth/session";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function allocateProfitAction(input: CreateAllocationInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = allocateProfitSchema.parse({
      ...input,
      businessId: auth.businessId,
    });
    const allocation = await allocateProfit(validatedData);

    revalidatePath("/profit");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: allocation };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to allocate profit" };
  }
}

export async function allocateProfit503020Action(input: Allocate503020Input): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = allocateProfit503020Schema.parse({
      ...input,
      businessId: auth.businessId,
    });
    const result = await allocateProfit50_30_20(validatedData);

    revalidatePath("/profit");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to allocate 50/30/20 profit" };
  }
}

export async function getFinancialSummaryAction(businessId?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const summary = await getFinancialSummary(auth.businessId);
    return { success: true, data: summary };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch financial summary" };
  }
}
