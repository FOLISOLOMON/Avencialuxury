import { NextResponse } from "next/server";
import { DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { getPublicMarketingForStorefront } from "@/lib/marketing/service";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

export async function GET(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`storefront_marketing_get:${ip}`, {
      maxRequests: 60,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rl.retryAfterSeconds),
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const data = await getPublicMarketingForStorefront(DEFAULT_BUSINESS_ID, new Date());
    return NextResponse.json(
      { success: true, data },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: any) {
    console.error("GET /api/storefront/marketing error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load active promotions." },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
