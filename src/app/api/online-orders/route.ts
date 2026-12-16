import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { listOnlineOrdersForOwner } from "@/lib/storefront/orders";
import type { OnlineOrderStatusType } from "@/lib/storefront/types";
import { serializePlainObject } from "@/lib/utils";

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(req, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const status = (searchParams.get("status") || "ALL") as OnlineOrderStatusType | "ALL";
    const search = searchParams.get("search") || undefined;

    const orders = await listOnlineOrdersForOwner({
      businessId: auth!.businessId,
      status,
      search,
    });

    return NextResponse.json(
      { success: true, data: serializePlainObject(orders) },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    if (err?.code === "P2021") {
      return NextResponse.json(
        {
          success: false,
          error:
            "Storefront order tables are not initialized in this database yet. Please run 'npx prisma migrate deploy' on your target database.",
        },
        { status: 503 }
      );
    }
    console.error("GET /api/online-orders error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load online orders." },
      { status: 500 }
    );
  }
}
