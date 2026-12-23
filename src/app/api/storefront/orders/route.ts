import { NextResponse } from "next/server";
import { z } from "zod";
import { createOnlineOrder } from "@/lib/storefront/orders";
import { getAuthenticatedStorefrontCustomer } from "@/lib/storefront/customer-auth";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const CreateOrderSchema = z.object({
  customerName: z.string().trim().min(2, "Full name is required").max(120),
  customerPhone: z.string().trim().min(9, "Valid phone number is required").max(30),
  deliveryLocation: z.string().trim().min(3, "Delivery location is required").max(300),
  deliveryZone: z.string().trim().max(120).optional().nullable(),
  deliveryNotes: z.string().trim().max(500).optional().nullable(),
  promoOrReferralCode: z.string().trim().max(50).optional().nullable(),
  giftWrapRequested: z.boolean().optional().default(false),
  giftMessage: z.string().trim().max(300).optional().nullable(),
  applyStoreCredit: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(8).max(128),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(120),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .min(1, "Please add at least one fragrance to your bag")
    .max(50),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_create_order:${ip}`, {
      maxRequests: 15,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Too many order requests from this device. Please wait a minute and try again.",
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = CreateOrderSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || "Please check your order details.";
      return NextResponse.json(
        { success: false, error: firstIssue },
        { status: 400 }
      );
    }

    const customerAuth = await getAuthenticatedStorefrontCustomer(req).catch(() => null);

    const result = await createOnlineOrder({
      accountId: customerAuth?.account.id || null,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      deliveryLocation: parsed.data.deliveryLocation,
      deliveryZone: parsed.data.deliveryZone || null,
      deliveryNotes: parsed.data.deliveryNotes || null,
      promoOrReferralCode: parsed.data.promoOrReferralCode || null,
      giftWrapRequested: Boolean(parsed.data.giftWrapRequested),
      giftMessage: parsed.data.giftMessage || null,
      applyStoreCredit: Boolean(customerAuth && parsed.data.applyStoreCredit),
      idempotencyKey: parsed.data.idempotencyKey,
      items: parsed.data.items,
    });

    return NextResponse.json(
      {
        success: true,
        data: result.order,
        idempotentReplay: result.idempotentReplay,
      },
      {
        status: result.idempotentReplay ? 200 : 201,
        headers: { "Cache-Control": "no-store, must-revalidate" },
      }
    );
  } catch (err: any) {
    if (err?.code === "P2021") {
      console.error("POST /api/storefront/orders P2021 missing tables:", err);
      return NextResponse.json(
        {
          success: false,
          error: "Storefront service is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 }
      );
    }

    const message = (err?.message || "Could not submit order request.")
      .replace(/^PROMO_INVALID:\s*/, "")
      .replace(/^REFERRAL_INVALID:\s*/, "");
    if (err?.message?.includes("IDEMPOTENCY_KEY_CONFLICT")) {
      return NextResponse.json(
        {
          success: false,
          error: "This submission reference is already in use. Please refresh and try again.",
        },
        { status: 409 }
      );
    }

    const isClientError =
      err?.message?.includes("PROMO_INVALID:") ||
      err?.message?.includes("REFERRAL_INVALID:") ||
      message.includes("Invalid Ghana") ||
      message.includes("empty") ||
      message.includes("unavailable") ||
      message.includes("GIFT_WRAP_UNAVAILABLE") ||
      message.includes("Gift message") ||
      message.includes("remaining in stock") ||
      message.includes("name") ||
      message.includes("location") ||
      message.includes("quantity");

    if (!isClientError) {
      console.error("POST /api/storefront/orders error:", err);
    }

    return NextResponse.json(
      {
        success: false,
        error: isClientError
          ? message
          : "We could not process your order request right now. Please try again or reach us on WhatsApp.",
      },
      { status: isClientError ? 400 : 500 }
    );
  }
}
