"use server";

import { revalidatePath } from "next/cache";
import { createProductSchema, updateProductSchema } from "@/lib/validation/schemas";
import {
  createProduct,
  updateProduct,
  getProducts,
  getProductById,
  getProductByBarcode,
  deleteProduct,
  CreateProductInput,
  UpdateProductInput,
} from "@/lib/services/products";
import { serializePlainObject } from "@/lib/utils";
import { requireServerActionAuth } from "@/lib/auth/session";
import { validateCloudinaryProductImageUrl } from "@/lib/media/cloudinary-core";
import { getConfiguredCloudinaryCloudName } from "@/lib/media/cloudinary";

export type ActionResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
};

function sanitizeProductForWorker(p: any) {
  if (!p) return p;
  const { defaultCostPrice, defaultCostPriceNum, batchItems, ...safe } = p;
  return safe;
}

export async function createProductAction(input: CreateProductInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = createProductSchema.parse({
      ...input,
      businessId: auth.businessId,
    });

    let validatedImageUrl: string | undefined = undefined;
    if (input.imageUrl !== undefined && input.imageUrl !== null && String(input.imageUrl).trim() !== "") {
      const imgCheck = validateCloudinaryProductImageUrl(
        String(input.imageUrl).trim(),
        getConfiguredCloudinaryCloudName(),
        { requireCloudName: true }
      );
      if (!imgCheck.valid || !imgCheck.normalizedUrl) {
        throw new Error(imgCheck.reason || "Invalid product image URL.");
      }
      validatedImageUrl = imgCheck.normalizedUrl;
    }

    const product = await createProduct({
      ...validatedData,
      ...(validatedImageUrl !== undefined ? { imageUrl: validatedImageUrl } : {}),
    });

    revalidatePath("/products");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");

    return { success: true, data: serializePlainObject(product) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to create product" };
  }
}

export async function updateProductAction(input: UpdateProductInput): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    const validatedData = updateProductSchema.parse({
      ...input,
      businessId: auth.businessId,
    });

    let validatedImageUrl: string | null | undefined = undefined;
    if (input.imageUrl !== undefined) {
      if (input.imageUrl === null || String(input.imageUrl).trim() === "") {
        validatedImageUrl = null;
      } else {
        const imgCheck = validateCloudinaryProductImageUrl(
          String(input.imageUrl).trim(),
          getConfiguredCloudinaryCloudName(),
          { requireCloudName: true }
        );
        if (!imgCheck.valid || !imgCheck.normalizedUrl) {
          throw new Error(imgCheck.reason || "Invalid product image URL.");
        }
        validatedImageUrl = imgCheck.normalizedUrl;
      }
    }

    const product = await updateProduct({
      ...validatedData,
      ...(validatedImageUrl !== undefined ? { imageUrl: validatedImageUrl } : {}),
    });

    revalidatePath("/products");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");

    return { success: true, data: serializePlainObject(product) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update product" };
  }
}

export async function getProductsAction(businessId?: string, search?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    const products = await getProducts(auth.businessId, search);
    const output =
      auth.user.role === "WORKER"
        ? products.map((p) => sanitizeProductForWorker(p))
        : products;
    return { success: true, data: serializePlainObject(output) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch products" };
  }
}

export async function getProductByIdAction(id: string, businessId?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    if (!id) throw new Error("Product ID is required");
    const product = await getProductById(id, auth.businessId);
    const output = auth.user.role === "WORKER" ? sanitizeProductForWorker(product) : product;
    return { success: true, data: serializePlainObject(output) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch product" };
  }
}

export async function getProductByBarcodeAction(barcode: string, businessId?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth();
    if (!barcode) throw new Error("Barcode is required");
    const product = await getProductByBarcode(barcode, auth.businessId);
    const output = auth.user.role === "WORKER" ? sanitizeProductForWorker(product) : product;
    return { success: true, data: serializePlainObject(output) };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to fetch product by barcode" };
  }
}

export async function deleteProductAction(id: string, businessId?: string): Promise<ActionResponse> {
  try {
    const auth = await requireServerActionAuth({ allowedRoles: ["OWNER"] });
    if (!id) throw new Error("Product ID is required");
    await deleteProduct(id, auth.businessId);

    revalidatePath("/products");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete product" };
  }
}
