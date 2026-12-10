import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { updateMatchContactStatus } from "@/lib/services/stock-matching";

const statusSchema = z.object({
  status: z.enum([
    "NOT_CONTACTED",
    "WHATSAPP_OPENED",
    "MARKED_CONTACTED",
    "CUSTOMER_RESPONDED",
    "PURCHASED",
    "NOT_INTERESTED",
    "DISMISSED",
  ]),
  note: z.string().max(1000).nullable().optional(),
  dismissReason: z.string().max(500).nullable().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: "Match ID is required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid status payload" },
        { status: 400 }
      );
    }

    const result = await updateMatchContactStatus({
      businessId: auth!.businessId,
      matchId: id.trim(),
      status: parsed.data.status,
      note: parsed.data.note,
      dismissReason: parsed.data.dismissReason,
      actorId: auth!.user.id,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to update match contact status";
    const status = msg.includes("MATCH_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
