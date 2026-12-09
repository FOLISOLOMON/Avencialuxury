import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { reconcileActiveBatchesLifecycle } from "@/lib/services/batches";
import { logAudit } from "@/lib/services/audit";
import { serializePlainObject } from "@/lib/utils";

/**
 * Authorized maintenance endpoint to evaluate and close depleted ACTIVE batches
 * using the canonical Product ASC -> Batch ASC -> BatchItem ASC lock order.
 * Idempotent and safe to retry; keeps all GET batch/report endpoints read-only.
 */
export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => ({}));
    const candidateIds = Array.isArray(body?.batchIds)
      ? body.batchIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : undefined;

    const completedBatchIds = await reconcileActiveBatchesLifecycle(
      auth!.businessId,
      candidateIds,
      auth!.user.id
    );

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "BATCH_LIFECYCLE_RECONCILED",
      entityType: "BATCH",
      entityId: completedBatchIds[0] || null,
      details: {
        completedBatchIds,
        completedCount: completedBatchIds.length,
        scopedCandidateCount: candidateIds?.length ?? null,
      },
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject({
        completedBatchIds,
        completedCount: completedBatchIds.length,
      }),
    });
  } catch (error: any) {
    console.error("POST /api/batches/reconcile error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to reconcile batch lifecycle" },
      { status: 500 }
    );
  }
}
