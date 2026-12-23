import { NextResponse } from "next/server";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

export async function GET(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_products:${ip}`, {
      maxRequests: 90,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please slow down." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") || undefined;
    const department = searchParams.get("department") || undefined;
    const category = searchParams.get("category") || undefined;
    const finish = searchParams.get("finish") || undefined;
    const fragranceFamily = searchParams.get("family") || undefined;
    const concentration = searchParams.get("concentration") || undefined;
    const minPriceRaw = searchParams.get("minPrice");
    const maxPriceRaw = searchParams.get("maxPrice");
    const sort = (searchParams.get("sort") || "featured") as
      | "featured"
      | "newest"
      | "price-asc"
      | "price-desc"
      | "best-selling";
    const page = Number(searchParams.get("page") || "1");
    const pageSize = Number(searchParams.get("pageSize") || "24");

    const minPrice = minPriceRaw !== null && minPriceRaw !== "" ? Number(minPriceRaw) : null;
    const maxPrice = maxPriceRaw !== null && maxPriceRaw !== "" ? Number(maxPriceRaw) : null;

    const result = await getStorefrontCatalog({
      search,
      department,
      category,
      finish,
      fragranceFamily,
      concentration,
      minPrice: minPrice !== null && Number.isFinite(minPrice) ? minPrice : null,
      maxPrice: maxPrice !== null && Number.isFinite(maxPrice) ? maxPrice : null,
      sort,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 24,
    });

    return NextResponse.json(
      { success: true, data: result },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err) {
    console.error("GET /api/storefront/products error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to load fragrances right now." },
      { status: 500 }
    );
  }
}
