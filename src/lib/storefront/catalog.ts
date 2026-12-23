import { prisma, DEFAULT_BUSINESS_ID } from "@/lib/db/prisma";
import {
  extractCatalogFacets,
  extractProductIdFromSlug,
  filterAndSortStorefrontProducts,
  toPublicStorefrontProduct,
  type StorefrontCatalogFilterParams,
} from "./catalog-core";
import type { PublicStorefrontProduct, StorefrontCatalogFacets } from "./types";

async function getBusinessCurrency(businessId: string): Promise<string> {
  const biz = await prisma.business.findUnique({
    where: { id: businessId },
    select: { currency: true },
  });
  return biz?.currency || "GHS";
}

async function getSoldUnitsByProductId(businessId: string): Promise<Map<string, number>> {
  const rows = await prisma.saleItem.groupBy({
    by: ["productId"],
    where: {
      sale: {
        businessId,
        status: { notIn: ["VOIDED", "REFUNDED"] },
      },
    },
    _sum: { quantity: true },
  });

  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.productId, Number(r._sum.quantity || 0));
  }
  return map;
}

function isScentProfileColumnFallbackError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const name = (err as { name?: string })?.name;
  const msg = err instanceof Error ? err.message : String(err || "");
  return (
    code === "P2022" ||
    name === "PrismaClientValidationError" ||
    ((msg.includes("Unknown field") || msg.includes("does not exist")) &&
      (msg.includes("gender") ||
        msg.includes("longevity") ||
        msg.includes("sillage") ||
        msg.includes("shade") ||
        msg.includes("finish")))
  );
}

function buildCatalogProductSelect(businessId: string, includeScentProfile: boolean): any {
  return {
    id: true,
    name: true,
    brand: true,
    category: true,
    size: true,
    fragranceFamily: true,
    fragranceNotes: true,
    concentration: true,
    occasionTags: true,
    ...(includeScentProfile
      ? { gender: true, longevity: true, sillage: true, shade: true, finish: true }
      : {}),
    description: true,
    imageUrl: true,
    sellingPrice: true,
    lowStockThreshold: true,
    isActive: true,
    createdAt: true,
    batchItems: {
      where: {
        quantityRemaining: { gt: 0 },
        batch: {
          businessId,
          status: "ACTIVE",
        },
      },
      select: {
        quantityRemaining: true,
        batch: {
          select: { status: true },
        },
      },
    },
  };
}

async function fetchStorefrontProductsWithFallback(businessId: string) {
  try {
    return await prisma.product.findMany({
      where: {
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, true),
      orderBy: { createdAt: "desc" },
    });
  } catch (err) {
    if (!isScentProfileColumnFallbackError(err)) throw err;
    return await prisma.product.findMany({
      where: {
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, false),
      orderBy: { createdAt: "desc" },
    });
  }
}

async function fetchStorefrontProductByIdWithFallback(productId: string, businessId: string) {
  try {
    return await prisma.product.findFirst({
      where: {
        id: productId,
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, true),
    });
  } catch (err) {
    if (!isScentProfileColumnFallbackError(err)) throw err;
    return await prisma.product.findFirst({
      where: {
        id: productId,
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, false),
    });
  }
}

async function fetchStorefrontProductsByIdsWithFallback(
  productIds: string[],
  businessId: string
): Promise<any[]> {
  try {
    return await prisma.product.findMany({
      where: {
        id: { in: productIds },
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, true),
    });
  } catch (err) {
    if (!isScentProfileColumnFallbackError(err)) throw err;
    return await prisma.product.findMany({
      where: {
        id: { in: productIds },
        businessId,
        isActive: true,
      },
      select: buildCatalogProductSelect(businessId, false),
    });
  }
}

/**
 * Fetches active, publicly displayable storefront products with strictly whitelisted fields.
 * Never queries or exposes purchase costs, batch costs, or supplier information.
 */
export async function getStorefrontCatalog(
  options: StorefrontCatalogFilterParams & {
    businessId?: string;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<{
  products: PublicStorefrontProduct[];
  allInStockCount: number;
  facets: StorefrontCatalogFacets;
  currency: string;
  page: number;
  pageSize: number;
  totalPages: number;
  totalFiltered: number;
}> {
  const businessId = options.businessId || DEFAULT_BUSINESS_ID;
  const [currency, rawProducts, soldMap] = await Promise.all([
    getBusinessCurrency(businessId),
    fetchStorefrontProductsWithFallback(businessId),
    getSoldUnitsByProductId(businessId),
  ]);

  const mappedAll = rawProducts.map((p: any) =>
    toPublicStorefrontProduct(p, {
      currency,
      unitsSold: soldMap.get(p.id) || 0,
    })
  );

  const inStockAll = mappedAll.filter((p) => p.availableQuantity > 0 && p.sellingPrice > 0);
  const facets = extractCatalogFacets(inStockAll);

  const filtered = filterAndSortStorefrontProducts(mappedAll, options);
  const pageSize = Math.min(250, Math.max(1, options.pageSize || 24));
  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const page = Math.min(totalPages, Math.max(1, options.page || 1));
  const start = (page - 1) * pageSize;

  return {
    products: filtered.slice(start, start + pageSize),
    allInStockCount: inStockAll.length,
    facets,
    currency,
    page,
    pageSize,
    totalPages,
    totalFiltered,
  };
}

export async function getStorefrontProductBySlugOrId(
  slugOrId: string,
  businessId = DEFAULT_BUSINESS_ID
): Promise<PublicStorefrontProduct | null> {
  const productId = extractProductIdFromSlug(slugOrId);
  if (!productId) return null;

  const [currency, product, soldAgg] = await Promise.all([
    getBusinessCurrency(businessId),
    fetchStorefrontProductByIdWithFallback(productId, businessId),
    prisma.saleItem.aggregate({
      where: {
        productId,
        sale: {
          businessId,
          status: { notIn: ["VOIDED", "REFUNDED"] },
        },
      },
      _sum: { quantity: true },
    }),
  ]);

  if (!product) return null;
  const dto = toPublicStorefrontProduct(product as any, {
    currency,
    unitsSold: Number(soldAgg._sum.quantity || 0),
  });
  if (dto.sellingPrice <= 0) return null;
  return dto;
}

export async function getStorefrontProductsByIds(
  productIds: string[],
  businessId = DEFAULT_BUSINESS_ID
): Promise<Map<string, PublicStorefrontProduct>> {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map();

  const [currency, rows] = await Promise.all([
    getBusinessCurrency(businessId),
    fetchStorefrontProductsByIdsWithFallback(uniqueIds, businessId),
  ]);

  const map = new Map<string, PublicStorefrontProduct>();
  for (const p of rows) {
    const dto = toPublicStorefrontProduct(p, { currency });
    if (dto.sellingPrice > 0) {
      map.set(dto.id, dto);
    }
  }
  return map;
}
