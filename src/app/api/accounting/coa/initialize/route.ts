import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { initializeChartOfAccounts } from "@/lib/services/financial-core";

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const created = await initializeChartOfAccounts(auth!.businessId);
    const totalAccounts = await prisma.account.count({
      where: { businessId: auth!.businessId },
    });

    return NextResponse.json({
      success: true,
      data: {
        createdCount: created.length,
        totalAccounts,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to initialize Chart of Accounts" },
      { status: 400 }
    );
  }
}
