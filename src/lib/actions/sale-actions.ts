"use server";

import { revalidatePath } from "next/cache";
import { createSaleSchema } from "@/lib/validation/schemas";
import { createSale, voidSale, CreateSaleInput } from "@/lib/services/sales";
import { requireServerActionAuth } from "@/lib/auth/session";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function createSaleAction(input: CreateSaleInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    if (auth.user.role === "WORKER" && input.discount && input.discount > 0) {
      throw new Error("Forbidden: Workers are not authorized to apply sale discounts without owner approval.");
    }
    const validatedData = createSaleSchema.parse({
      ...input,
      businessId: auth.businessId,
      creatorId: auth.user.id,
      discount: auth.user.role === "WORKER" ? 0 : input.discount,
    });
    const sale = await createSale(validatedData);

    revalidatePath("/sales");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath("/batches");
    revalidatePath("/customers");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: sale };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to process sale" };
  }
}

export async function voidSaleAction(saleId: string, reason?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const sale = await voidSale(saleId, reason, auth.businessId);

    revalidatePath("/sales");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath("/batches");
    revalidatePath("/customers");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return { success: true, data: sale };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to void sale" };
  }
}
