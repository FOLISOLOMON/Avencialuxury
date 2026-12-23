import { NextResponse } from "next/server";
import {
  createProduct,
  getProducts,
  getQuickPriceCatalogMeta,
  getQuickPriceProducts,
} from "@/lib/services/products";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";
import { validateCloudinaryProductImageUrl } from "@/lib/media/cloudinary-core";
import { getConfiguredCloudinaryCloudName } from "@/lib/media/cloudinary";

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode");
    const search = searchParams.get("search") || undefined;

    if (mode === "quick-price") {
      const sinceVersionParam = searchParams.get("sinceVersion");
      const sinceCountParam = searchParams.get("sinceCount");
      const sinceVersion =
        sinceVersionParam !== null && /^\d+$/.test(sinceVersionParam)
          ? Number(sinceVersionParam)
          : null;
      const sinceCount =
        sinceCountParam !== null && /^\d+$/.test(sinceCountParam)
          ? Number(sinceCountParam)
          : null;

      const meta = await getQuickPriceCatalogMeta(auth!.businessId);

      if (
        !search &&
        sinceVersion !== null &&
        sinceCount !== null &&
        sinceVersion === meta.catalogVersion &&
        sinceCount === meta.activeCount
      ) {
        return NextResponse.json(
          {
            success: true,
            notModified: true,
            meta,
          },
          {
            headers: {
              "Cache-Control": "no-store, no-cache, must-revalidate",
            },
          }
        );
      }

      const items = await getQuickPriceProducts(auth!.businessId, search);
      const data = items.map((item) => ({
        ...item,
        currency: meta.currency,
      }));

      return NextResponse.json(
        {
          success: true,
          notModified: false,
          data: serializePlainObject(data),
          meta,
        },
        {
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
          },
        }
      );
    }

    const includeArchived = searchParams.get("includeArchived") === "true" && auth!.user.role === "OWNER";
    const products = await getProducts(auth!.businessId, search, includeArchived);

    // Data minimization for worker: do not expose confidential purchase costs
    if (auth!.user.role === "WORKER") {
      const sanitized = products.map((p: any) => ({
        id: p.id,
        name: p.name,
        barcode: p.barcode,
        sku: p.sku,
        description: p.description,
        category: p.category,
        brand: p.brand,
        size: p.size,
        fragranceFamily: p.fragranceFamily ?? null,
        fragranceNotes: p.fragranceNotes ?? [],
        concentration: p.concentration ?? null,
        occasionTags: p.occasionTags ?? [],
        gender: p.gender ?? null,
        longevity: p.longevity ?? null,
        sillage: p.sillage ?? null,
        shade: p.shade ?? null,
        finish: p.finish ?? null,
        imageUrl: p.imageUrl ?? null,
        sellingPrice: p.sellingPrice,
        sellingPriceNum: p.sellingPriceNum ?? (typeof p.sellingPrice?.toNumber === "function" ? p.sellingPrice.toNumber() : Number(p.sellingPrice || 0)),
        remainingStock: p.remainingStock ?? p.stockLevel ?? 0,
        stockLevel: p.stockLevel ?? p.remainingStock ?? 0,
        stock: p.remainingStock ?? p.stockLevel ?? 0,
        lowStockThreshold: p.lowStockThreshold,
        lowStockAlert: p.lowStockThreshold,
        isLowStock: p.isLowStock ?? (Number(p.remainingStock || 0) <= Number(p.lowStockThreshold || 5)),
        isActive: p.isActive,
        updatedAt: p.updatedAt,
        // defaultCostPrice redacted
      }));
      return NextResponse.json({ success: true, data: serializePlainObject(sanitized) });
    }

    return NextResponse.json({ success: true, data: serializePlainObject(products) });
  } catch (error: any) {
    console.error("GET /api/products error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch products" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    // Creating products and configuring prices is strictly OWNER only
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ success: false, error: "Product name is required" }, { status: 400 });
    }

    const sellingPrice = parseFloat(body.sellingPrice);
    if (isNaN(sellingPrice) || sellingPrice < 0) {
      return NextResponse.json({ success: false, error: "Selling price must be a valid non-negative number" }, { status: 400 });
    }

    const defaultCostPrice = parseFloat(body.defaultCostPrice);
    if (isNaN(defaultCostPrice) || defaultCostPrice < 0) {
      return NextResponse.json({ success: false, error: "Default cost price must be a valid non-negative number" }, { status: 400 });
    }

    let lowStockThreshold: number | undefined = undefined;
    if (body.lowStockThreshold !== undefined && body.lowStockThreshold !== null) {
      const parsedThreshold = parseInt(body.lowStockThreshold, 10);
      if (isNaN(parsedThreshold) || parsedThreshold < 0) {
        return NextResponse.json({ success: false, error: "Low stock threshold must be a non-negative integer" }, { status: 400 });
      }
      lowStockThreshold = parsedThreshold;
    }

    let initialStock: number | undefined = undefined;
    if (body.initialStock !== undefined && body.initialStock !== null) {
      const parsedStock = parseInt(body.initialStock, 10);
      if (isNaN(parsedStock) || parsedStock < 0) {
        return NextResponse.json({ success: false, error: "Initial stock must be a non-negative integer" }, { status: 400 });
      }
      initialStock = parsedStock;
    }

    let validatedImageUrl: string | undefined = undefined;
    if (body.imageUrl !== undefined && body.imageUrl !== null && String(body.imageUrl).trim() !== "") {
      const imgCheck = validateCloudinaryProductImageUrl(
        String(body.imageUrl).trim(),
        getConfiguredCloudinaryCloudName(),
        { requireCloudName: true }
      );
      if (!imgCheck.valid || !imgCheck.normalizedUrl) {
        return NextResponse.json(
          { success: false, error: imgCheck.reason || "Invalid product image URL." },
          { status: 400 }
        );
      }
      validatedImageUrl = imgCheck.normalizedUrl;
    }

    const product = await createProduct({
      businessId: auth!.businessId,
      name: body.name.trim(),
      barcode: body.barcode ? String(body.barcode).trim() : undefined,
      sku: body.sku ? String(body.sku).trim() : undefined,
      description: body.description ? String(body.description).trim() : undefined,
      category: body.category ? String(body.category).trim() : undefined,
      brand: body.brand ? String(body.brand).trim() : undefined,
      size: body.size ? String(body.size).trim() : undefined,
      fragranceFamily: body.fragranceFamily ? String(body.fragranceFamily).trim() : undefined,
      fragranceNotes: Array.isArray(body.fragranceNotes) ? body.fragranceNotes.map(String) : undefined,
      concentration: body.concentration ? String(body.concentration).trim() : undefined,
      occasionTags: Array.isArray(body.occasionTags) ? body.occasionTags.map(String) : undefined,
      gender: body.gender ? String(body.gender).trim() : undefined,
      longevity: body.longevity ? String(body.longevity).trim() : undefined,
      sillage: body.sillage ? String(body.sillage).trim() : undefined,
      shade: body.shade ? String(body.shade).trim() : undefined,
      finish: body.finish ? String(body.finish).trim() : undefined,
      imageUrl: validatedImageUrl,
      sellingPrice,
      defaultCostPrice,
      lowStockThreshold,
      initialStock,
      batchId: body.batchId || undefined,
      actorId: auth!.user.id,
      isZeroCostConfirmed: body.isZeroCostConfirmed === true,
      zeroCostConfirmationReason:
        typeof body.zeroCostConfirmationReason === "string"
          ? body.zeroCostConfirmationReason
          : undefined,
    });

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "PRODUCT_CREATED",
      entityType: "PRODUCT",
      entityId: product.id,
      details: { name: product.name, sellingPrice, defaultCostPrice },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(product) });
  } catch (error: any) {
    console.error("POST /api/products error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to create product" }, { status: 400 });
  }
}
