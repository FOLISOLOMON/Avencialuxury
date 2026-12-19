import { NextResponse } from "next/server";
import { z } from "zod";
import { registerPublicRestockInterest } from "@/lib/storefront/restock-requests";
import { getAuthenticatedStorefrontCustomer } from "@/lib/storefront/customer-auth";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const RestockRequestSchema = z.object({
  productId: z.string().trim().min(1, "Product is required").max(120),
  customerName: z.string().trim().min(2, "Please enter your name").max(120),
  customerPhone: z.string().trim().min(9, "Please enter a valid WhatsApp number").max(30),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: "Please tick the box to receive a WhatsApp restock notification.",
    }),
  }),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_restock_waitlist:${ip}`, {
      maxRequests: 20,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Too many notification requests from this device. Please try again in a minute.",
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = RestockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Please check your name and WhatsApp number.",
        },
        { status: 400 }
      );
    }

    const customerAuth = await getAuthenticatedStorefrontCustomer(req).catch(() => null);
    const result = await registerPublicRestockInterest({
      productId: parsed.data.productId,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      consentAccepted: parsed.data.consentAccepted,
      accountId: customerAuth?.account.id || null,
    });

    return NextResponse.json(
      {
        success: true,
        data: result,
      },
      { status: result.alreadyRegistered ? 200 : 201 }
    );
  } catch (error: any) {
    const msg = error?.message || "Unable to register restock notification.";
    const status = msg.includes("PRODUCT_NOT_FOUND")
      ? 404
      : msg.includes("PRODUCT_IN_STOCK")
      ? 409
      : 400;
    return NextResponse.json(
      { success: false, error: msg.replace(/^[A-Z_]+:\s*/, "") },
      { status }
    );
  }
}
