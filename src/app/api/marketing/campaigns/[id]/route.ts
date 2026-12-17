import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";
import { prisma } from "@/lib/db/prisma";
import { serializePlainObject } from "@/lib/utils";
import {
  deleteOwnerMarketingCampaign,
  isMissingMarketingTableError,
  MarketingValidationError,
  updateOwnerMarketingCampaign,
} from "@/lib/marketing/service";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };
const MIGRATION_PENDING_ERROR =
  "Marketing Studio's database migration has not been applied yet. Please apply migration 20261217100000_add_marketing_campaigns to this environment before managing campaigns.";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json(
        { success: false, error: "Campaign ID is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const campaign = await prisma.marketingCampaign.findFirst({
      where: { id, businessId: auth!.businessId },
    });

    if (!campaign) {
      return NextResponse.json(
        { success: false, error: "Campaign not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, data: serializePlainObject(campaign) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    if (isMissingMarketingTableError(err)) {
      return NextResponse.json(
        { success: false, error: MIGRATION_PENDING_ERROR },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    console.error("GET /api/marketing/campaigns/[id] error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load campaign." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_update:${auth!.user.id}`, {
      maxRequests: 40,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many campaign update requests. Please wait a moment." },
        { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json(
        { success: false, error: "Campaign ID is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updated = await updateOwnerMarketingCampaign(
      auth!.businessId,
      auth!.user.id,
      id,
      body
    );

    return NextResponse.json(
      { success: true, data: serializePlainObject(updated) },
      { headers: NO_STORE_HEADERS }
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
    console.error("PATCH /api/marketing/campaigns/[id] error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to update campaign." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_delete:${auth!.user.id}`, {
      maxRequests: 25,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many delete requests. Please wait a moment." },
        { status: 429, headers: { ...NO_STORE_HEADERS, "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json(
        { success: false, error: "Campaign ID is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const expectedUpdatedAt = req.headers.get("x-expected-updated-at");
    const result = await deleteOwnerMarketingCampaign(
      auth!.businessId,
      auth!.user.id,
      id,
      expectedUpdatedAt ? { expectedUpdatedAt } : undefined
    );
    return NextResponse.json(
      { success: true, data: result },
      { headers: NO_STORE_HEADERS }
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
    console.error("DELETE /api/marketing/campaigns/[id] error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to delete campaign." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
