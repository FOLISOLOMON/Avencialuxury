import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { getAuthenticatedStorefrontCustomer } from "@/lib/storefront/customer-auth";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";
import { validateStorefrontCode } from "@/lib/marketing/promotions";
import { getStorefrontIncentivesConfig } from "@/lib/storefront/incentives";
import { evaluateFreeDeliveryProgress } from "@/lib/storefront/incentives-core";

const ValidateSchema = z.object({
  code: z.string().trim().min(1, "Please enter a promotional or referral code.").max(50),
  customerPhone: z.string().trim().max(30).optional().nullable(),
  deliveryZone: z.string().trim().max(120).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(120),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(50),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_promo_validate:${ip}`, {
      maxRequests: 30,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Too many code verification attempts. Please wait a moment.",
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = ValidateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid promotional code request.",
        },
        { status: 400 }
      );
    }

    const customerAuth = await getAuthenticatedStorefrontCustomer(req).catch(() => null);
    const businessId = DEFAULT_BUSINESS_ID;
    const incentives = await getStorefrontIncentivesConfig(businessId);

    const result = await validateStorefrontCode({
      businessId,
      code: parsed.data.code,
      items: parsed.data.items,
      customerPhone: parsed.data.customerPhone || customerAuth?.account.phone || null,
      accountId: customerAuth?.account.id || null,
      customerId: customerAuth?.account.customerId || null,
      currency: incentives.freeDeliveryCurrency || "GHS",
    });

    if (!result.valid) {
      return NextResponse.json(
        {
          success: false,
          error: result.reason || "This code is not valid for your current bag.",
        },
        { status: 400 }
      );
    }

    const freeDelivery = evaluateFreeDeliveryProgress({
      config: incentives,
      merchandiseSubtotal: result.merchandiseSubtotal || 0,
      discount: result.discountAmount || 0,
      deliveryZone: parsed.data.deliveryZone,
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          ...result,
          freeDelivery,
        },
      },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    console.error("POST /api/storefront/promos/validate error:", err);
    return NextResponse.json(
      { success: false, error: "Could not validate promotional code." },
      { status: 500 }
    );
  }
}
