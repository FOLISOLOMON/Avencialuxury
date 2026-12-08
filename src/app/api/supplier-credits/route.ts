import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { createSupplierCredit } from "@/lib/services/supplier-finance";
import { SupplierCreditLineType, SupplierCreditStatus } from "@prisma/client";

const creditLineSchema = z.object({
  lineNumber: z.coerce.number().int().min(1),
  description: z.string().trim().min(1, "Line description is required"),
  amount: z.coerce.number().positive("Line amount must be > 0"),
  lineType: z
    .enum(["OPERATING_EXPENSE_REVERSAL", "GOODS_INVENTORY_ADJUSTMENT", "LANDED_COST_MANUAL_REVIEW"])
    .optional(),
  creditAccountCode: z.string().trim().min(1, "creditAccountCode is required"),
});

const createCreditSchema = z.object({
  supplierId: z.string().trim().min(1, "supplierId is required"),
  creditNumber: z.string().trim().min(1, "creditNumber is required"),
  creditDate: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  lines: z.array(creditLineSchema).min(1, "At least one credit line is required"),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim();
    const supplierIdParam = searchParams.get("supplierId")?.trim();
    const validStatuses = new Set(Object.values(SupplierCreditStatus));

    const credits = await prisma.supplierCredit.findMany({
      where: {
        businessId: auth!.businessId,
        ...(statusParam && validStatuses.has(statusParam as SupplierCreditStatus)
          ? { status: statusParam as SupplierCreditStatus }
          : {}),
        ...(supplierIdParam ? { supplierId: supplierIdParam } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: true,
        lines: { orderBy: { lineNumber: "asc" } },
        applications: {
          orderBy: { createdAt: "asc" },
          include: {
            invoice: {
              select: { id: true, invoiceNumber: true, totalAmount: true, status: true },
            },
            reversals: true,
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(credits) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load supplier credits" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = createCreditSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid supplier credit payload" },
        { status: 400 }
      );
    }

    const credit = await createSupplierCredit({
      businessId: auth!.businessId,
      supplierId: parsed.data.supplierId,
      creditNumber: parsed.data.creditNumber,
      creditDate: parsed.data.creditDate || undefined,
      notes: parsed.data.notes ?? null,
      createdById: auth!.user.id,
      lines: parsed.data.lines.map((l) => ({
        lineNumber: l.lineNumber,
        description: l.description,
        amount: l.amount,
        lineType: l.lineType ? (l.lineType as SupplierCreditLineType) : undefined,
        creditAccountCode: l.creditAccountCode,
      })),
    });

    return NextResponse.json({ success: true, data: serializePlainObject(credit) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to create supplier credit";
    const status = msg.includes("Unique constraint") || msg.includes("already exists") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
