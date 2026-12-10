import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { addCustomerInterest, listCustomerInterests } from "@/lib/services/customer-intelligence";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const createInterestSchema = z.object({
  customerId: z.string().trim().min(1, "customerId is required"),
  productId: z.string().trim().min(1, "productId is required"),
  priority: z.enum(["NORMAL", "HIGH"]).optional(),
  source: z.enum(["STAFF_RECORDED", "CUSTOMER_REQUEST"]).optional(),
  notifyOnRestock: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get("customerId") || undefined;
    const productId = searchParams.get("productId") || undefined;
    const statusParam = (searchParams.get("status") || "ALL").toUpperCase();
    const status =
      statusParam === "ACTIVE" || statusParam === "FULFILLED" || statusParam === "CANCELLED"
        ? statusParam
        : "ALL";

    const interests = await listCustomerInterests(auth!.businessId, {
      customerId,
      productId,
      status,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(interests) });
  } catch (error: any) {
    console.error("GET /api/customer-intelligence/interests error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch interested products" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => null);
    const parsed = createInterestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid interest payload" },
        { status: 400 }
      );
    }

    const created = await addCustomerInterest({
      businessId: auth!.businessId,
      actorId: auth!.user.id,
      ...parsed.data,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(created) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to record customer product interest";
    const status = msg.includes("NOT_FOUND")
      ? 404
      : msg.includes("ACTIVE_INTEREST_EXISTS")
      ? 409
      : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
