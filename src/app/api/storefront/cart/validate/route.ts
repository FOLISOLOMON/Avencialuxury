import { NextResponse } from "next/server";
import { z } from "zod";
import { getStorefrontProductsByIds } from "@/lib/storefront/catalog";
import { validateAndPriceCart } from "@/lib/storefront/order-core";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const CartValidateSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(120),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .max(50),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_cart:${ip}`, {
      maxRequests: 60,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = CartValidateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid cart items." },
        { status: 400 }
      );
    }

    if (parsed.data.items.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          items: [],
          subtotal: 0,
          currency: "GHS",
          hasIssues: false,
          issues: [],
        },
      });
    }

    const catalogById = await getStorefrontProductsByIds(
      parsed.data.items.map((i) => i.productId)
    );
    const validated = validateAndPriceCart(parsed.data.items, catalogById);

    return NextResponse.json(
      { success: true, data: validated },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err: any) {
    console.error("POST /api/storefront/cart/validate error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Unable to validate cart." },
      { status: 400 }
    );
  }
}
