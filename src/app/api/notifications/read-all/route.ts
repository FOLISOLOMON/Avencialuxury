import { NextRequest, NextResponse } from "next/server";
import { markAllNotificationsAsRead } from "@/lib/services/notifications";
import { requireAuth } from "@/lib/auth/session";

export async function PATCH(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const count = await markAllNotificationsAsRead(auth!.businessId);
    return NextResponse.json({ success: true, count });
  } catch (error: any) {
    console.error("PATCH /api/notifications/read-all error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to mark all as read" },
      { status: 500 }
    );
  }
}
