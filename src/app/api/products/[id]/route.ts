import { NextRequest, NextResponse } from "next/server";
import { updateProduct, getProductById } from "@/lib/services/products";
import { serializePlainObject } from "@/lib/utils";
import { requireAuth } from "@/lib/auth/session";
import { logAudit } from "@/lib/services/audit";
import { validateCloudinaryProductImageUrl } from "@/lib/media/cloudinary-core";
import {
  deleteCloudinaryAssetIfUnreferenced,
  getConfiguredCloudinaryCloudName,
} from "@/lib/media/cloudinary";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { auth, errorResponse } = await requireAuth(req);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Product ID is required" }, { status: 400 });
    }

    const product = await getProductById(id, auth!.businessId);
    if (!product) {
      return NextResponse.json({ success: false, error: "Product not found" }, { status: 404 });
    }

    if (auth!.user.role === "WORKER") {
      const p = product as any;
      const sanitized = {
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
      };
      return NextResponse.json({ success: true, data: serializePlainObject(sanitized) });
    }

    return NextResponse.json({ success: true, data: serializePlainObject(product) });
  } catch (error: any) {
    console.error("GET /api/products/[id] error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to fetch product" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Only OWNER can alter prices, costs, or product attributes
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["OWNER"] });
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ success: false, error: "Product ID is required" }, { status: 400 });
    }

    const body = await req.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    let sellingPrice: number | undefined = undefined;
    if (body.sellingPrice !== undefined && body.sellingPrice !== null) {
      sellingPrice = parseFloat(body.sellingPrice);
      if (isNaN(sellingPrice) || sellingPrice < 0) {
        return NextResponse.json({ success: false, error: "Selling price must be a valid non-negative number" }, { status: 400 });
      }
    }

    let defaultCostPrice: number | undefined = undefined;
    if (body.defaultCostPrice !== undefined && body.defaultCostPrice !== null) {
      defaultCostPrice = parseFloat(body.defaultCostPrice);
      if (isNaN(defaultCostPrice) || defaultCostPrice < 0) {
        return NextResponse.json({ success: false, error: "Default cost price must be a valid non-negative number" }, { status: 400 });
      }
    }

    let lowStockThreshold: number | undefined = undefined;
    if (body.lowStockThreshold !== undefined && body.lowStockThreshold !== null) {
      lowStockThreshold = parseInt(body.lowStockThreshold, 10);
      if (isNaN(lowStockThreshold) || lowStockThreshold < 0) {
        return NextResponse.json({ success: false, error: "Low stock threshold must be a non-negative integer" }, { status: 400 });
      }
    }

    const existingProduct = await getProductById(id, auth!.businessId);
    if (!existingProduct) {
      return NextResponse.json({ success: false, error: "Product not found" }, { status: 404 });
    }

    let validatedImageUrl: string | null | undefined = undefined;
    if (body.imageUrl !== undefined) {
      if (body.imageUrl === null || String(body.imageUrl).trim() === "") {
        validatedImageUrl = null;
      } else {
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
    }

    const updated = await updateProduct({
      id,
      businessId: auth!.businessId,
      name: body.name !== undefined ? String(body.name).trim() : undefined,
      barcode: body.barcode !== undefined ? (body.barcode ? String(body.barcode).trim() : null) : undefined,
      sku: body.sku !== undefined ? (body.sku ? String(body.sku).trim() : null) : undefined,
      description: body.description !== undefined ? (body.description ? String(body.description).trim() : null) : undefined,
      category: body.category !== undefined ? (body.category ? String(body.category).trim() : null) : undefined,
      brand: body.brand !== undefined ? (body.brand ? String(body.brand).trim() : null) : undefined,
      size: body.size !== undefined ? (body.size ? String(body.size).trim() : null) : undefined,
      fragranceFamily:
        body.fragranceFamily !== undefined
          ? body.fragranceFamily
            ? String(body.fragranceFamily).trim()
            : null
          : undefined,
      fragranceNotes:
        body.fragranceNotes !== undefined
          ? Array.isArray(body.fragranceNotes)
            ? body.fragranceNotes.map(String)
            : []
          : undefined,
      concentration:
        body.concentration !== undefined
          ? body.concentration
            ? String(body.concentration).trim()
            : null
          : undefined,
      occasionTags:
        body.occasionTags !== undefined
          ? Array.isArray(body.occasionTags)
            ? body.occasionTags.map(String)
            : []
          : undefined,
      gender:
        body.gender !== undefined
          ? body.gender
            ? String(body.gender).trim()
            : null
          : undefined,
      longevity:
        body.longevity !== undefined
          ? body.longevity
            ? String(body.longevity).trim()
            : null
          : undefined,
      sillage:
        body.sillage !== undefined
          ? body.sillage
            ? String(body.sillage).trim()
            : null
          : undefined,
      shade:
        body.shade !== undefined
          ? body.shade
            ? String(body.shade).trim()
            : null
          : undefined,
      finish:
        body.finish !== undefined
          ? body.finish
            ? String(body.finish).trim()
            : null
          : undefined,
      imageUrl: validatedImageUrl,
      sellingPrice,
      defaultCostPrice,
      lowStockThreshold,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
    });

    // Safely clean up the previous Cloudinary asset ONLY after the product update succeeded
    if (
      validatedImageUrl !== undefined &&
      existingProduct.imageUrl &&
      existingProduct.imageUrl !== validatedImageUrl
    ) {
      deleteCloudinaryAssetIfUnreferenced(existingProduct.imageUrl).catch((cleanupErr) => {
        console.warn("[ProductImageCleanup] Non-blocking cleanup warning:", cleanupErr);
      });
    }

    await logAudit({
      businessId: auth!.businessId,
      userId: auth!.user.id,
      action: "PRODUCT_UPDATED",
      entityType: "PRODUCT",
      entityId: id,
      details: {
        priceChanged: sellingPrice !== undefined && sellingPrice !== existingProduct.sellingPrice.toNumber(),
        newSellingPrice: sellingPrice,
        previousSellingPrice: existingProduct.sellingPrice.toNumber(),
      },
    });

    return NextResponse.json({ success: true, data: serializePlainObject(updated) });
  } catch (error: any) {
    console.error("PATCH /api/products/[id] error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update product" },
      { status: 500 }
    );
  }
}
