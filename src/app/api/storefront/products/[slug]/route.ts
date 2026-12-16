import { NextResponse } from "next/server";
import { getStorefrontProductBySlugOrId } from "@/lib/storefront/catalog";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_product_detail:${ip}`, {
      maxRequests: 120,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { slug } = await context.params;
    const product = await getStorefrontProductBySlugOrId(slug);
    if (!product) {
      return NextResponse.json(
        { success: false, error: "Fragrance not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: product },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err) {
    console.error("GET /api/storefront/products/[slug] error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to load fragrance details." },
      { status: 500 }
    );
  }
}
