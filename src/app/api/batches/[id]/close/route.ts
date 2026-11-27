import { NextResponse } from "next/server";
import { closeBatch } from "@/lib/services/batches";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Batch ID is required" }, { status: 400 });
    }

    const updated = await closeBatch(id.trim(), auth!.businessId);

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "BATCH_CLOSED",
      entityType: "BATCH",
      entityId: updated.id,
      details: { reference: updated.reference, status: updated.status },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    console.error("POST /api/batches/[id]/close error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to close batch" }, { status: 400 });
  }
}
