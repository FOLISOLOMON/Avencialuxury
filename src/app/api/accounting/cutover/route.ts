import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { logAudit } from "@/lib/services/audit";

const REQUIRED_COA_CODES = [
  "1110",
  "1120",
  "1130",
  "1210",
  "1310",
  "1390",
  "2110",
  "2120",
  "4110",
  "5110",
];

const activateCutoverSchema = z.object({
  confirmCutover: z.literal(true, {
    errorMap: () => ({ message: "Explicit confirmation (confirmCutover: true) is required." }),
  }),
  signOffNote: z.string().trim().min(5, "A sign-off note of at least 5 characters is required."),
});

async function getCutoverReadiness(businessId: string) {
  const [setting, accounts, unverifiedLegacyBatchCount, nullPesewaBatchItemCount] = await Promise.all([
    prisma.setting.findUnique({
      where: { businessId },
      select: { id: true, cutoverActivatedAt: true },
    }),
    prisma.account.findMany({
      where: { businessId },
      select: { id: true, code: true, isActive: true },
    }),
    prisma.batch.count({
      where: { businessId, salesHistoryStatus: "UNVERIFIED_LEGACY" },
    }),
    prisma.batchItem.count({
      where: { batch: { businessId }, totalCostPesewas: null },
    }),
  ]);

  const acct1390 = accounts.find((a) => a.code === "1390");
  let clearing1390Balance = 0;
  if (acct1390) {
    const agg = await prisma.journalEntry.aggregate({
      where: {
        businessId,
        accountId: acct1390.id,
        transaction: { status: "POSTED" },
      },
      _sum: { debit: true, credit: true },
    });
    clearing1390Balance =
      Math.round((Number(agg._sum.debit || 0) - Number(agg._sum.credit || 0)) * 100) / 100;
  }

  const activeCodes = new Set(accounts.filter((a) => a.isActive).map((a) => a.code));
  const missingRequiredCodes = REQUIRED_COA_CODES.filter((c) => !activeCodes.has(c));

  return {
    cutoverActivatedAt: setting?.cutoverActivatedAt ?? null,
    isActivated: Boolean(setting?.cutoverActivatedAt),
    readiness: {
      coaInitialized: missingRequiredCodes.length === 0,
      accountCount: accounts.length,
      missingRequiredCodes,
      unverifiedLegacyBatchCount,
      nullPesewaBatchItemCount,
      clearing1390Balance,
    },
  };
}

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const status = await getCutoverReadiness(auth!.businessId);
    return NextResponse.json({ success: true, data: serializePlainObject(status) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to read cutover status" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = activateCutoverSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid cutover activation payload" },
        { status: 400 }
      );
    }

    const businessId = auth!.businessId;
    const current = await getCutoverReadiness(businessId);
    if (current.isActivated) {
      return NextResponse.json(
        {
          success: false,
          error: `Financial cutover was already activated at ${current.cutoverActivatedAt?.toISOString()}.`,
        },
        { status: 409 }
      );
    }

    if (!current.readiness.coaInitialized) {
      return NextResponse.json(
        {
          success: false,
          error: `ERR_CUTOVER_COA_INCOMPLETE: Missing required active COA accounts: ${current.readiness.missingRequiredCodes.join(", ")}`,
        },
        { status: 400 }
      );
    }

    const activatedAt = new Date();
    const updated = await prisma.setting.update({
      where: { businessId },
      data: { cutoverActivatedAt: activatedAt },
      select: { businessId: true, cutoverActivatedAt: true },
    });

    await logAudit({
      businessId,
      userId: auth!.user.id,
      action: "FINANCIAL_CUTOVER_ACTIVATED",
      entityType: "SETTING",
      entityId: businessId,
      details: {
        cutoverActivatedAt: activatedAt.toISOString(),
        signOffNote: parsed.data.signOffNote,
        readinessSnapshot: current.readiness,
      },
    });

    return NextResponse.json({
      success: true,
      data: serializePlainObject({
        cutoverActivatedAt: updated.cutoverActivatedAt,
        isActivated: true,
      }),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to activate financial cutover" },
      { status: 400 }
    );
  }
}
