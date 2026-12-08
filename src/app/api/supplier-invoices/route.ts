import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireAuth } from "@/lib/auth/session";
import { serializePlainObject } from "@/lib/utils";
import { createSupplierInvoice } from "@/lib/services/supplier-finance";
import { SupplierInvoiceLineType, SupplierInvoiceStatus } from "@prisma/client";

const receiptMatchSchema = z.object({
  receiptItemId: z.string().trim().min(1),
  matchedUnits: z.coerce.number().int().min(1),
  allocatedAmount: z.coerce.number().positive().optional().nullable(),
});

const invoiceLineSchema = z.object({
  lineNumber: z.coerce.number().int().min(1),
  description: z.string().trim().min(1, "Line description is required"),
  amount: z.coerce.number().positive("Line amount must be > 0"),
  lineType: z
    .enum(["OPERATING_EXPENSE", "GOODS_INVENTORY", "LANDED_COST", "IMPORT_VAT_BLOCKED"])
    .optional(),
  debitAccountCode: z.string().trim().min(1, "debitAccountCode is required"),
  matchedReceiptItemId: z.string().trim().optional().nullable(),
  matchedUnits: z.coerce.number().int().min(1).optional().nullable(),
  receiptMatches: z.array(receiptMatchSchema).optional(),
});

const createInvoiceSchema = z.object({
  supplierId: z.string().trim().min(1, "supplierId is required"),
  invoiceNumber: z.string().trim().min(1, "invoiceNumber is required"),
  invoiceDate: z.string().trim().min(1, "invoiceDate is required"),
  dueDate: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
  lines: z.array(invoiceLineSchema).min(1, "At least one invoice line is required"),
});

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status")?.trim();
    const supplierIdParam = searchParams.get("supplierId")?.trim();

    const validStatuses = new Set(Object.values(SupplierInvoiceStatus));
    const invoices = await prisma.supplierInvoice.findMany({
      where: {
        businessId: auth!.businessId,
        ...(statusParam && validStatuses.has(statusParam as SupplierInvoiceStatus)
          ? { status: statusParam as SupplierInvoiceStatus }
          : {}),
        ...(supplierIdParam ? { supplierId: supplierIdParam } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: true,
        lines: {
          orderBy: { lineNumber: "asc" },
          include: {
            landedCostClassification: true,
            landedCostAllocations: {
              include: { reversal: true },
            },
            targetShipment: {
              select: { id: true, shipmentNumber: true, status: true },
            },
          },
        },
        paymentAllocations: {
          include: {
            payment: {
              select: { id: true, paymentReference: true, status: true, paymentDate: true },
            },
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(invoices) });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load supplier invoices" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid supplier invoice payload" },
        { status: 400 }
      );
    }

    const invoice = await createSupplierInvoice({
      businessId: auth!.businessId,
      supplierId: parsed.data.supplierId,
      invoiceNumber: parsed.data.invoiceNumber,
      invoiceDate: parsed.data.invoiceDate,
      dueDate: parsed.data.dueDate || null,
      notes: parsed.data.notes || null,
      createdById: auth!.user.id,
      lines: parsed.data.lines.map((l) => ({
        lineNumber: l.lineNumber,
        description: l.description,
        amount: l.amount,
        lineType: l.lineType ? (l.lineType as SupplierInvoiceLineType) : undefined,
        debitAccountCode: l.debitAccountCode,
        matchedReceiptItemId: l.matchedReceiptItemId || null,
        matchedUnits: l.matchedUnits ?? null,
        receiptMatches: l.receiptMatches,
      })),
    });

    return NextResponse.json({ success: true, data: serializePlainObject(invoice) }, { status: 201 });
  } catch (error: any) {
    const msg = error?.message || "Failed to create supplier invoice";
    const status = msg.includes("already exists") || msg.includes("DUPLICATE") ? 409 : 400;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
