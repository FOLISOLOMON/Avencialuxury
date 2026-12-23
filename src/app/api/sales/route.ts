import { NextResponse } from "next/server";
import { createSale, stripIdempotencyMarker } from "@/lib/services/sales";
import { sanitizeSaleForWorker } from "@/lib/services/sale-sanitizer";
import { getSalesReport } from "@/lib/services/reports";
import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);

    // If worker, strictly enforce scoping to their own sales
    let creatorIdFilter = searchParams.get("creatorId") || undefined;
    if (auth!.user.role === "WORKER") {
      creatorIdFilter = auth!.user.id;
    }

    const filter = {
      quickRange: searchParams.get("quickRange") || undefined,
      startDate: searchParams.get("startDate") || undefined,
      endDate: searchParams.get("endDate") || undefined,
      customerId: searchParams.get("customerId") || undefined,
      paymentStatus: searchParams.get("paymentStatus") || undefined,
      paymentMethod: searchParams.get("paymentMethod") || undefined,
      batchId: searchParams.get("batchId") || undefined,
      productId: searchParams.get("productId") || undefined,
      creatorId: creatorIdFilter,
      search: searchParams.get("search") || undefined,
    };

    const result = await getSalesReport(auth!.businessId, filter);

    // Data minimization for worker: do NOT expose total gross profits or purchase costs
    if (auth!.user.role === "WORKER") {
      const sanitizedSales = result.sales.map((s) => ({
        id: s.id,
        saleDate: s.saleDate,
        subtotal: s.subtotal,
        discount: s.discount,
        totalAmount: s.totalAmount,
        amountPaid: s.amountPaid,
        balanceDue: s.balanceDue,
        dueDate: s.dueDate,
        paymentMethod: s.paymentMethod,
        paymentStatus: s.paymentStatus,
        status: s.status,
        notes: stripIdempotencyMarker(s.notes),
        customer: s.customer,
        creator: s.creator,
        cancellationRequest: s.cancellationRequest,
        saleItems: s.saleItems.map((item) => ({
          id: item.id,
          productId: item.productId,
          product: item.product,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          revenue: item.revenue,
          // unitCost, cost, profit redacted
        })),
      }));

      return NextResponse.json({
        success: true,
        data: serializePlainObject(sanitizedSales),
        summary: {
          totalSalesCount: sanitizedSales.filter((s) => s.status !== "VOIDED").length,
          totalRevenue: result.summary.totalSalesRevenue,
          totalAmountCollected: result.summary.totalAmountCollected,
          totalOutstanding: result.summary.totalOutstanding,
        },
      });
    }

    // Owner view: complete financial reports
    const summaryWithAliases = {
      ...result.summary,
      totalRevenue: result.summary.totalSalesRevenue,
      totalSalesCount: result.summary.totalTransactions,
    };

    const ownerSales = result.sales.map((s) => ({
      ...s,
      notes: stripIdempotencyMarker(s.notes),
    }));

    return NextResponse.json({
      success: true,
      data: serializePlainObject(ownerSales),
      summary: serializePlainObject(summaryWithAliases),
      paymentMethodBreakdown: serializePlainObject(result.paymentMethodBreakdown),
      dailySalesTrend: serializePlainObject(result.dailySalesTrend),
    });
  } catch (error: any) {
    console.error("GET /api/sales error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch sales history" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ success: false, error: "A sale must contain at least one item" }, { status: 400 });
    }

    // Product lookup and authoritative pricing verification
    const productIds = body.items.map((i: any) => String(i.productId || "").trim()).filter(Boolean);
    const dbProducts = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        businessId: auth!.businessId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        sellingPrice: true,
      },
    });

    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    const items: Array<{ productId: string; quantity: number; unitPrice: number }> = [];
    for (let index = 0; index < body.items.length; index++) {
      const item = body.items[index];
      const pId = item.productId ? String(item.productId).trim() : "";
      if (!pId) {
        return NextResponse.json({ success: false, error: `Item ${index + 1} must have a valid product ID` }, { status: 400 });
      }

      const product = productMap.get(pId);
      if (!product) {
        return NextResponse.json({ success: false, error: `Product not found or inactive for item ${index + 1}` }, { status: 400 });
      }

      const rawQty = Number(item.quantity);
      if (!Number.isInteger(rawQty) || rawQty <= 0) {
        return NextResponse.json({ success: false, error: `Item ${index + 1} quantity must be a positive integer (> 0)` }, { status: 400 });
      }
      const qty = rawQty;

      let unitPrice = parseFloat(item.unitPrice);
      const configuredSellingPrice = product.sellingPrice.toNumber();

      // WORKER PRICE PROTECTION: Workers cannot alter product prices without owner authorization
      if (auth!.user.role === "WORKER") {
        unitPrice = configuredSellingPrice;
      } else {
        if (isNaN(unitPrice) || unitPrice < 0) {
          unitPrice = configuredSellingPrice;
        }
      }

      items.push({
        productId: pId,
        quantity: qty,
        unitPrice,
      });
    }

    // Sales discount (validated by sales service to ensure discount <= subtotal)
    let discount = 0;
    if (body.discount !== undefined && body.discount !== null) {
      discount = parseFloat(body.discount);
      if (isNaN(discount) || discount < 0) {
        return NextResponse.json({ success: false, error: "Discount must be a valid non-negative number" }, { status: 400 });
      }
    }

    // Workers can apply validated discounts (<= subtotal checked in createSale), while unit price remains locked above.

    const rawIdempotencyKey =
      request.headers.get("x-offline-idempotency-key") ||
      request.headers.get("x-idempotency-key") ||
      (body.idempotencyKey ? String(body.idempotencyKey) : null);
    const idempotencyKey = rawIdempotencyKey ? rawIdempotencyKey.trim().slice(0, 128) : undefined;

    let amountPaid: number | undefined = undefined;
    if (body.amountPaid !== undefined && body.amountPaid !== null) {
      amountPaid = parseFloat(body.amountPaid);
      if (isNaN(amountPaid) || amountPaid < 0) {
        return NextResponse.json({ success: false, error: "Amount paid must be a valid non-negative number" }, { status: 400 });
      }
    }

    let saleDate: Date | undefined = undefined;
    if (body.saleDate && auth!.user.role === "OWNER") {
      const parsedDate = new Date(body.saleDate);
      if (!isNaN(parsedDate.getTime())) {
        saleDate = parsedDate;
      }
    }

    let dueDate: Date | undefined = undefined;
    if (body.dueDate) {
      const parsedDueDate = new Date(body.dueDate);
      if (isNaN(parsedDueDate.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid payment due date format" }, { status: 400 });
      }
      dueDate = parsedDueDate;
    }

    let splitPayments: any[] | undefined = undefined;
    if (Array.isArray(body.payments) && body.payments.length > 0) {
      splitPayments = [];
      for (let i = 0; i < body.payments.length; i++) {
        const p = body.payments[i];
        const amt = Number(p?.amount);
        if (!Number.isFinite(amt) || amt <= 0) {
          return NextResponse.json(
            { success: false, error: `Payment tender #${i + 1} must have a positive amount (> 0)` },
            { status: 400 }
          );
        }
        splitPayments.push({
          paymentMethod: p.paymentMethod || "CASH",
          amount: amt,
          paymentRef: p.paymentRef ? String(p.paymentRef).trim() : null,
          notes: p.notes ? String(p.notes).trim() : null,
        });
      }
    }

    let storeCreditAmount: number | undefined = undefined;
    if (body.storeCreditAmount !== undefined && body.storeCreditAmount !== null && body.storeCreditAmount !== "") {
      const parsedCredit = parseFloat(body.storeCreditAmount);
      if (isNaN(parsedCredit) || parsedCredit < 0) {
        return NextResponse.json({ success: false, error: "Store credit amount must be a valid non-negative number" }, { status: 400 });
      }
      storeCreditAmount = parsedCredit;
    }

    const sale = await createSale({
      businessId: auth!.businessId,
      creatorId: auth!.user.id, // Strictly bind authoritative creator from session
      customerId: body.customerId ? String(body.customerId).trim() : undefined,
      saleDate,
      dueDate,
      discount,
      paymentMethod: body.paymentMethod || "CASH",
      amountPaid,
      storeCreditAmount,
      payments: splitPayments,
      notes: body.notes ? String(body.notes).trim() : undefined,
      idempotencyKey,
      items,
    });

    const responseSale = auth!.user.role === "WORKER" ? sanitizeSaleForWorker(sale) : sale;
    return NextResponse.json({ success: true, data: serializePlainObject(responseSale) });
  } catch (error: any) {
    console.error("POST /api/sales error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to record sale" }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    let saleId = searchParams.get("id") || undefined;
    let reason = searchParams.get("reason") || undefined;

    if (!saleId) {
      const body = await request.json().catch(() => ({}));
      saleId = body.saleId || body.id;
      reason = body.reason || reason;
    }

    if (!saleId || typeof saleId !== "string" || !saleId.trim()) {
      return NextResponse.json({ success: false, error: "Sale ID is required to void a sale" }, { status: 400 });
    }

    const { voidSale } = await import("@/lib/services/sales");
    const voided = await voidSale(saleId.trim(), reason ? String(reason).trim() : undefined, auth!.businessId);

    return NextResponse.json({ success: true, data: serializePlainObject(voided) });
  } catch (error: any) {
    console.error("DELETE /api/sales error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to void sale" }, { status: 400 });
  }
}
