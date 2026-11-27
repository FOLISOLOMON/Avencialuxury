import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getWhatsAppLogs } from "@/lib/services/whatsapp";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const businessId = auth!.businessId;

    const executions = await prisma.automationExecution.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    const whatsAppLogs = await getWhatsAppLogs(businessId, 50);

    return NextResponse.json({
      success: true,
      data: {
        automationExecutions: serializePlainObject(executions),
        whatsAppLogs: serializePlainObject(whatsAppLogs),
      },
    });
  } catch (error: any) {
    console.error("GET /api/automation/history error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch automation history" },
      { status: 500 }
    );
  }
}
