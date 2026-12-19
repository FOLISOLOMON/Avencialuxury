"use server";

import { revalidatePath } from "next/cache";
import { createBatchSchema } from "@/lib/validation/schemas";
import { createBatch, getActiveBatches, closeBatch, updateBatchAdditionalCosts, CreateBatchInput } from "@/lib/services/batches";
import { requireServerActionAuth } from "@/lib/auth/session";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function createBatchAction(input: CreateBatchInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = createBatchSchema.parse({
      ...input,
      businessId: auth.businessId,
    });
    const batch = await createBatch({
      ...validatedData,
      actorId: auth.user.id,
    });

    revalidatePath("/batches");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: batch };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create batch" };
  }
}

export async function getActiveBatchesAction(businessId?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const batches = await getActiveBatches(auth.businessId);
    return { success: true, data: batches };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch active batches" };
  }
}

export async function closeBatchAction(batchId: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!batchId) throw new Error("Batch ID is required");
    const batch = await closeBatch(batchId, auth.businessId);

    revalidatePath("/batches");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: batch };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to close batch" };
  }
}

export async function updateBatchAdditionalCostsAction(
  batchId: string,
  businessId: string,
  additionalCosts: number
): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!batchId) throw new Error("Batch ID is required");
    const batch = await updateBatchAdditionalCosts(batchId, auth.businessId, additionalCosts);

    revalidatePath("/batches");
    revalidatePath("/inventory");
    revalidatePath("/reports");

    return { success: true, data: batch };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update additional costs" };
  }
}
