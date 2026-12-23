import { NextResponse } from "next/server";
import { z } from "zod";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import {
  extractCatalogFacets,
  findClosestFragranceAlternatives,
  recommendFragrances,
} from "@/lib/storefront/catalog-core";
import { isFragranceFinderEligible } from "@/lib/catalog/product-taxonomy";
import {
  checkDistributedRateLimit,
  getClientIpAddress,
} from "@/lib/storefront/rate-limit";

const FinderSchema = z.object({
  vibes: z.array(z.string().max(40)).max(6).optional(),
  occasions: z.array(z.string().max(40)).max(6).optional(),
  fragranceFamily: z.string().max(60).optional().nullable(),
  concentration: z.string().max(60).optional().nullable(),
  budgetMax: z.number().positive().max(100000).optional().nullable(),
  intendedFor: z.string().max(40).optional().nullable(),
  longevity: z.string().max(60).optional().nullable(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIpAddress(req);
    const rl = await checkDistributedRateLimit(`sf_finder:${ip}`, {
      maxRequests: 40,
      windowMs: 60_000,
      sharedStore: "redis-only",
      ipAddress: ip,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please try again shortly." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = FinderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid finder preferences." },
        { status: 400 }
      );
    }

    const catalog = await getStorefrontCatalog({ page: 1, pageSize: 250 });
    const eligibleProducts = catalog.products.filter((p) =>
      isFragranceFinderEligible(p.category)
    );
    const recommendations = recommendFragrances(eligibleProducts, parsed.data, 6);
    const closestAlternatives =
      recommendations.length === 0
        ? findClosestFragranceAlternatives(eligibleProducts, parsed.data, 3)
        : [];

    return NextResponse.json(
      {
        success: true,
        data: {
          recommendations,
          closestAlternatives,
          facets: extractCatalogFacets(
            eligibleProducts.filter((p) => p.availableQuantity > 0 && p.sellingPrice > 0)
          ),
          totalAvailableCount: eligibleProducts.filter(
            (p) => p.availableQuantity > 0 && p.sellingPrice > 0
          ).length,
        },
      },
      { headers: { "Cache-Control": "no-store, must-revalidate" } }
    );
  } catch (err) {
    console.error("POST /api/storefront/fragrance-finder error:", err);
    return NextResponse.json(
      { success: false, error: "Unable to compute fragrance recommendations right now." },
      { status: 500 }
    );
  }
}
