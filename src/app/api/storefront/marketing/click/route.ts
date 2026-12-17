import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { recordPublicCampaignClick } from "@/lib/marketing/service";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const ClickSchema = z.object({
  campaignId: z.string().trim().min(1).max(64),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const body = await req.json().catch(() => null);
    const parsed = ClickSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid campaign identifier." },
        { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const rl = await checkDistributedRateLimit(
      `storefront_marketing_click:${ip}:${parsed.data.campaignId}`,
      {
        maxRequests: 30,
        windowMs: 60_000,
        sharedStore: "db",
        ipAddress: ip,
      }
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Rate limit exceeded." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rl.retryAfterSeconds),
            "Cache-Control": "no-store, max-age=0",
          },
        }
      );
    }

    const result = await recordPublicCampaignClick(
      parsed.data.campaignId,
      DEFAULT_BUSINESS_ID,
      new Date()
    );
    return NextResponse.json(
      { success: true, data: result },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: any) {
    console.error("POST /api/storefront/marketing/click error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to record click." },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
