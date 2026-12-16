import { NextResponse } from "next/server";
import { z } from "zod";
import { lookupOnlineOrderByReferenceAndPhone } from "@/lib/storefront/orders";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const LookupSchema = z.object({
  orderReference: z.string().trim().min(5).max(64),
  phone: z.string().trim().min(9).max(30),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_order_status:${ip}`, {
      maxRequests: 20,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many lookup attempts. Please wait a minute." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = LookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid order reference and Ghana phone number." },
        { status: 400 }
      );
    }

    const order = await lookupOnlineOrderByReferenceAndPhone({
      orderReference: parsed.data.orderReference,
      phone: parsed.data.phone,
    });

    if (!order) {
      return NextResponse.json(
        {
          success: false,
          error: "No matching order request was found for that reference and phone number.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: order },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    if (err?.code === "P2021") {
      console.error("POST /api/storefront/orders/status P2021 missing tables:", err);
      return NextResponse.json(
        {
          success: false,
          error: "Storefront service is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 }
      );
    }
    const msg = err?.message || "";
    if (msg.includes("Invalid Ghana")) {
      return NextResponse.json({ success: false, error: msg }, { status: 400 });
    }
    console.error("POST /api/storefront/orders/status error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to look up order status right now." },
      { status: 500 }
    );
  }
}
