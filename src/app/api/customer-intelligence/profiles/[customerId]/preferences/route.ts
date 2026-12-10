import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  sanitizeCustomerIntelligenceProfileForRole,
  upsertManualPreferences,
} from "@/lib/services/customer-intelligence";

const manualPreferencesSchema = z.object({
  manualPreferredBrands: z.array(z.string()).optional(),
  manualFragranceFamilies: z.array(z.string()).optional(),
  manualFragranceNotes: z.array(z.string()).optional(),
  manualCategories: z.array(z.string()).optional(),
  manualConcentrations: z.array(z.string()).optional(),
  manualBottleSizes: z.array(z.string()).optional(),
  manualOccasions: z.array(z.string()).optional(),
  budgetMin: z.number().nonnegative().nullable().optional(),
  budgetMax: z.number().nonnegative().nullable().optional(),
  staffNotes: z.string().max(2000).nullable().optional(),
});

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ customerId: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { customerId } = await params;
    if (!customerId?.trim()) {
      return NextResponse.json({ success: false, error: "Customer ID is required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = manualPreferencesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid preferences payload" },
        { status: 400 }
      );
    }

    const updated = await upsertManualPreferences({
      businessId: auth!.businessId,
      customerId: customerId.trim(),
      actorId: auth!.user.id,
      ...parsed.data,
    });

    const responseData = sanitizeCustomerIntelligenceProfileForRole(updated, auth!.user.role);
    return NextResponse.json({ success: true, data: serializePlainObject(responseData) });
  } catch (error: any) {
    const msg = error?.message || "Failed to update customer preferences";
    const status = msg.includes("CUSTOMER_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
