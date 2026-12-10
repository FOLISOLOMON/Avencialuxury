import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { recordMatchWhatsAppOpen } from "@/lib/services/stock-matching";

const whatsappOpenSchema = z.object({
  preparedMessage: z.string().trim().min(1, "preparedMessage is required").max(4000),
});

export async function POST(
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
    const parsed = whatsappOpenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid payload" },
        { status: 400 }
      );
    }

    const result = await recordMatchWhatsAppOpen({
      businessId: auth!.businessId,
      matchId: id.trim(),
      actorId: auth!.user.id,
      preparedMessage: parsed.data.preparedMessage,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) });
  } catch (error: any) {
    const msg = error?.message || "Failed to prepare WhatsApp outreach";
    const status = msg.includes("MATCH_NOT_FOUND") ? 404 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
