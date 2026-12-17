import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";
import { serializePlainObject } from "@/lib/utils";
import {
  isMissingMarketingTableError,
  MarketingValidationError,
  runMarketingCampaignAction,
} from "@/lib/marketing/service";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, must-revalidate" };
const MIGRATION_PENDING_ERROR =
  "Marketing Studio's database migration has not been applied yet. Please apply migration 20261217100000_add_marketing_campaigns to this environment before managing campaigns.";

const ActionBodySchema = z.object({
  action: z.enum([
    "publish",
    "schedule",
    "pause",
    "resume",
    "archive",
    "restore",
    "duplicate",
  ]),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  expectedUpdatedAt: z.string().nullable().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const rl = await checkDistributedRateLimit(`marketing_action:${auth!.user.id}`, {
      maxRequests: 40,
      windowMs: 60_000,
      sharedStore: "db",
      ipAddress: getClientIpAddress(req),
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many action requests. Please wait a moment." },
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
    const parsed = ActionBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid campaign action payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updated = await runMarketingCampaignAction(
      auth!.businessId,
      auth!.user.id,
      id,
      parsed.data.action,
      {
        startsAt: parsed.data.startsAt,
        endsAt: parsed.data.endsAt,
        expectedUpdatedAt: parsed.data.expectedUpdatedAt,
      }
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
    console.error("POST /api/marketing/campaigns/[id]/actions error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to perform campaign action." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
