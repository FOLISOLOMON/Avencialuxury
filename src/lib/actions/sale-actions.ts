"use server";

import { revalidatePath } from "next/cache";
import { createSaleSchema } from "@/lib/validation/schemas";
import { createSale, voidSale, CreateSaleInput } from "@/lib/services/sales";
import { sanitizeSaleForWorker } from "@/lib/services/sale-sanitizer";
import { requireServerActionAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

export async function createSaleAction(input: CreateSaleInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    const validatedData = createSaleSchema.parse({
      ...input,
      businessId: auth.businessId,
      creatorId: auth.user.id,
      discount: input.discount ?? 0,
    });

    if (auth.user.role === "WORKER") {
      const productIds = Array.from(
        new Set(validatedData.items.map((i) => i.productId).filter(Boolean))
      );
      const dbProducts = await prisma.product.findMany({
        where: {
          id: { in: productIds },
          businessId: auth.businessId,
          isActive: true,
        },
        select: { id: true, sellingPrice: true },
      });
      const productMap = new Map(dbProducts.map((p) => [p.id, p]));
      for (const item of validatedData.items) {
        const product = productMap.get(item.productId);
        if (!product) {
          throw new Error("Product not found or inactive");
        }
        item.unitPrice = product.sellingPrice.toNumber();
      }
      validatedData.saleDate = new Date();
    }

    const sale = await createSale({
      ...validatedData,
      businessId: auth.businessId,
      creatorId: auth.user.id,
    });

    revalidatePath("/sales");
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath("/batches");
    revalidatePath("/customers");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    const responseData = auth.user.role === "WORKER" ? sanitizeSaleForWorker(sale) : sale;
    return { success: true, data: responseData };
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
