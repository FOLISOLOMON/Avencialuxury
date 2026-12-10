import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  sanitizeCustomerIntelligenceProfileForRole,
  updateGeneralConsent,
} from "@/lib/services/customer-intelligence";

const consentSchema = z.object({
  generalNewStockConsent: z.boolean(),
  generalConsentNotes: z.string().max(1000).nullable().optional(),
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
    const parsed = consentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid consent payload" },
        { status: 400 }
      );
    }

    const updated = await updateGeneralConsent({
      businessId: auth!.businessId,
      customerId: customerId.trim(),
      actorId: auth!.user.id,
      generalNewStockConsent: parsed.data.generalNewStockConsent,
      generalConsentNotes: parsed.data.generalConsentNotes,
    });

    const responseData = sanitizeCustomerIntelligenceProfileForRole(updated, auth!.user.role);
    return NextResponse.json({ success: true, data: serializePlainObject(responseData) });
  } catch (error: any) {
    const msg = error?.message || "Failed to update customer consent";
    const status = msg.includes("CUSTOMER_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
