import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { recordSupplierPayment } from "@/lib/services/supplier-finance";
import { SupplierPaymentStatus } from "@prisma/client";

const createSupplierPaymentSchema = z.object({
  supplierId: z.string().trim().min(1, "supplierId is required"),
  paymentReference: z.string().trim().min(1, "paymentReference is required"),
  paymentDate: z.string().trim().optional().nullable(),
  tenderCode: z.string().trim().min(1, "tenderCode is required"),
  amount: z.coerce.number().positive("Payment amount must be > 0"),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().trim().min(1),
        amount: z.coerce.number().positive("Allocation amount must be > 0"),
      })
    )
    .min(1, "At least one invoice allocation is required"),
  notes: z.string().trim().max(2000).optional().nullable(),
  idempotencyKey: z.string().trim().optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim();
    const supplierIdParam = searchParams.get("supplierId")?.trim();
    const validStatuses = new Set(Object.values(SupplierPaymentStatus));

    const payments = await prisma.supplierPayment.findMany({
      where: {
        businessId: auth!.businessId,
        ...(statusParam && validStatuses.has(statusParam as SupplierPaymentStatus)
          ? { status: statusParam as SupplierPaymentStatus }
          : {}),
        ...(supplierIdParam ? { supplierId: supplierIdParam } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: true,
        allocations: {
          include: {
            invoice: {
              select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, status: true },
            },
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(payments) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load supplier payments" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = createSupplierPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid supplier payment payload" },
        { status: 400 }
      );
    }

    const result = await recordSupplierPayment({
      businessId: auth!.businessId,
      supplierId: parsed.data.supplierId,
      paymentReference: parsed.data.paymentReference,
      paymentDate: parsed.data.paymentDate || undefined,
      tenderCode: parsed.data.tenderCode,
      amount: parsed.data.amount,
      allocations: parsed.data.allocations,
      notes: parsed.data.notes ?? null,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      userId: auth!.user.id,
    });

    return NextResponse.json({ success: true, data: serializePlainObject(result) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to record supplier payment";
    const status = msg.includes("CONFLICT") || msg.includes("CUTOVER") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
