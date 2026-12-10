import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import {
  retryFailedStockArrivalEvents,
  reconcileMissingStockArrivalEvents,
} from "@/lib/services/stock-matching";

const reconcileSchema = z.object({
  lookbackHours: z.number().int().min(1).max(720).optional(),
  ignoreBackoff: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => ({}));
    const parsed = reconcileSchema.safeParse(body || {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid reconcile payload" },
        { status: 400 }
      );
    }

    const retries = await retryFailedStockArrivalEvents(auth!.businessId, {
      limit: parsed.data.limit,
      ignoreBackoff: parsed.data.ignoreBackoff,
    });
    const reconciliation = await reconcileMissingStockArrivalEvents(auth!.businessId, {
      lookbackHours: parsed.data.lookbackHours,
      limit: parsed.data.limit,
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject({ retries, reconciliation }),
    });
  } catch (error: any) {
    console.error("POST /api/customer-intelligence/arrival-events/reconcile error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to reconcile stock arrival events" },
      { status: 500 }
    );
  }
}
