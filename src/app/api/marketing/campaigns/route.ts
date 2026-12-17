import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";
import { serializePlainObject } from "@/lib/utils";
import {
  createOwnerMarketingCampaign,
  isMissingMarketingTableError,
  listOwnerMarketingCampaigns,
  MarketingValidationError,
} from "@/lib/marketing/service";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };
const MIGRATION_PENDING_ERROR =
  "Marketing Studio's database migration has not been applied yet. Please apply migration 20261217100000_add_marketing_campaigns to this environment before managing campaigns.";

export async function GET(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_list:${auth!.user.id}`, {
      maxRequests: 60,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many marketing requests. Please wait a moment." },
        { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const data = await listOwnerMarketingCampaigns(auth!.businessId);
    return NextResponse.json(
      { success: true, data: serializePlainObject(data) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    if (isMissingMarketingTableError(err)) {
      return NextResponse.json(
        { success: false, error: MIGRATION_PENDING_ERROR },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    console.error("GET /api/marketing/campaigns error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load marketing campaigns." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_create:${auth!.user.id}`, {
      maxRequests: 30,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many campaign write requests. Please wait a moment." },
        { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const created = await createOwnerMarketingCampaign(
      auth!.businessId,
      auth!.user.id,
      body
    );

    return NextResponse.json(
      { success: true, data: serializePlainObject(created) },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof MarketingValidationError) {
      return NextResponse.json(
        { success: false, error: err.message, errors: err.errors },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    if (isMissingMarketingTableError(err)) {
      return NextResponse.json(
        { success: false, error: MIGRATION_PENDING_ERROR },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    console.error("POST /api/marketing/campaigns error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to create marketing campaign." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
