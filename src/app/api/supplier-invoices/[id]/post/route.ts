import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { postSupplierInvoice } from "@/lib/services/supplier-finance";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Invoice ID is required" }, { status: 400 });
    }

    const result = await postSupplierInvoice({
      businessId: auth!.businessId,
      invoiceId: id.trim(),
      userId: auth!.user.id,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to post supplier invoice";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("CUTOVER") || msg.includes("ALREADY") || msg.includes("CONFLICT")
        ? 409
        : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
