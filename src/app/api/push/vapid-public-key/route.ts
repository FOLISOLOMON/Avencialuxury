import { NextRequest, NextResponse } from "next/server";
import { getPublicVapidKey } from "@/lib/services/push";
import { requireAuth } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
  if (errorResponse) return errorResponse;

  const publicKey = getPublicVapidKey();

  if (!publicKey) {
    return NextResponse.json(
      { success: false, error: "VAPID public key is not configured on the server" },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, publicKey });
}
