import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { bulkUpdateProductCategory } from "@/lib/services/products";
import { logAudit } from "@/lib/services/audit";

const BulkCategorySchema = z.object({
  productIds: z.array(z.string().min(1)).min(1, "Select at least one product").max(500),
  category: z.string().trim().min(1, "Target category is required").max(80),
  clearFragranceFields: z.boolean().optional().default(true),
  resetDefaultPerfumeSize: z.boolean().optional().default(true),
});

export async function PATCH(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = BulkCategorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid bulk category request",
        },
        { status: 400 }
      );
    }

    const result = await bulkUpdateProductCategory({
      businessId: auth!.businessId,
      productIds: parsed.data.productIds,
      category: parsed.data.category,
      clearFragranceFields: parsed.data.clearFragranceFields,
      resetDefaultPerfumeSize: parsed.data.resetDefaultPerfumeSize,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "PRODUCT_BULK_CATEGORY_UPDATED",
      entityType: "PRODUCT",
      entityId: "BULK",
      details: {
        category: result.category,
        requestedCount: parsed.data.productIds.length,
        updatedCount: result.updatedCount,
        resetSizeCount: result.resetSizeCount,
        clearFragranceFields: parsed.data.clearFragranceFields,
        resetDefaultPerfumeSize: parsed.data.resetDefaultPerfumeSize,
      },
    });

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error: any) {
    console.error("PATCH /api/products/bulk-category error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to update product categories",
      },
      { status: 400 }
    );
  }
}
