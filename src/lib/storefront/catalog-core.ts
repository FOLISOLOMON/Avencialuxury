import type {
  FragranceFinderInput,
  FragranceRecommendation,
  PublicStorefrontProduct,
  StorefrontAvailabilityStatus,
  StorefrontCatalogFacets,
} from "./types";

export interface RawCatalogProductInput {
  id: string;
  name: string;
  brand?: string | null;
  category?: string | null;
  size?: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  description?: string | null;
  imageUrl?: string | null;
  sellingPrice: number | { toNumber: () => number };
  lowStockThreshold?: number | null;
  isActive: boolean;
  createdAt: Date | string;
  batchItems?: Array<{
    quantityRemaining: number;
    batch: { status: string };
  }>;
  availableQuantity?: number;
}

export function slugifyProductName(name: string): string {
  const cleaned = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "fragrance";
}

export function buildProductSlug(name: string, id: string): string {
  return `${slugifyProductName(name)}--${id}`;
}

export function extractProductIdFromSlug(slugOrId: string): string {
  const trimmed = String(slugOrId || "").trim();
  if (!trimmed) return "";
  const idx = trimmed.lastIndexOf("--");
  if (idx !== -1 && idx + 2 < trimmed.length) {
    return trimmed.slice(idx + 2);
  }
  return trimmed;
}

export function computeAvailabilityStatus(
  availableQuantity: number,
  lowStockThreshold = 3
): StorefrontAvailabilityStatus {
  if (availableQuantity <= 0) return "OUT_OF_STOCK";
  if (availableQuantity <= Math.max(1, lowStockThreshold)) return "LOW_STOCK";
  return "IN_STOCK";
}

function toNumericPrice(val: number | { toNumber: () => number }): number {
  if (typeof val === "number") return Math.round(val * 100) / 100;
  if (val && typeof val.toNumber === "function") {
    return Math.round(val.toNumber() * 100) / 100;
  }
  const parsed = Number(val || 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

/**
 * Strictly maps a raw product record into a whitelisted PublicStorefrontProduct DTO.
 * Never exposes purchase cost, supplier data, profit margin, or internal batch details.
 */
export function toPublicStorefrontProduct(
  raw: RawCatalogProductInput,
  options?: { currency?: string; unitsSold?: number }
): PublicStorefrontProduct {
  const availableQuantity =
    typeof raw.availableQuantity === "number"
      ? Math.max(0, Math.floor(raw.availableQuantity))
      : (raw.batchItems || [])
          .filter((bi) => bi.batch?.status === "ACTIVE" && bi.quantityRemaining > 0)
          .reduce((sum, bi) => sum + bi.quantityRemaining, 0);

  const lowStockThreshold = raw.lowStockThreshold ?? 3;
  const createdAt =
    raw.createdAt instanceof Date
      ? raw.createdAt.toISOString()
      : String(raw.createdAt || new Date().toISOString());

  return {
    id: raw.id,
    slug: buildProductSlug(raw.name, raw.id),
    name: raw.name,
    brand: raw.brand || null,
    category: raw.category || null,
    size: raw.size || null,
    fragranceFamily: raw.fragranceFamily || null,
    fragranceNotes: Array.isArray(raw.fragranceNotes)
      ? raw.fragranceNotes.filter((n) => typeof n === "string" && n.trim().length > 0)
      : [],
    concentration: raw.concentration || null,
    occasionTags: Array.isArray(raw.occasionTags)
      ? raw.occasionTags.filter((t) => typeof t === "string" && t.trim().length > 0)
      : [],
    description: raw.description || null,
    imageUrl: raw.imageUrl || null,
    sellingPrice: toNumericPrice(raw.sellingPrice),
    currency: options?.currency || "GHS",
    availableQuantity,
    availabilityStatus: computeAvailabilityStatus(availableQuantity, lowStockThreshold),
    createdAt,
    ...(typeof options?.unitsSold === "number" ? { unitsSold: options.unitsSold } : {}),
  };
}

export interface StorefrontCatalogFilterParams {
  search?: string;
  category?: string;
  fragranceFamily?: string;
  concentration?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  includeOutOfStock?: boolean;
  sort?: "featured" | "newest" | "price-asc" | "price-desc" | "best-selling";
}

export function filterAndSortStorefrontProducts(
  products: PublicStorefrontProduct[],
  params: StorefrontCatalogFilterParams = {}
): PublicStorefrontProduct[] {
  const searchLower = params.search?.trim().toLowerCase() || "";
  const categoryLower = params.category?.trim().toLowerCase() || "";
  const familyLower = params.fragranceFamily?.trim().toLowerCase() || "";
  const concLower = params.concentration?.trim().toLowerCase() || "";

  const filtered = products.filter((p) => {
    if (!params.includeOutOfStock && p.availableQuantity <= 0) return false;
    if (p.sellingPrice <= 0) return false;

    if (searchLower) {
      const haystack = [
        p.name,
        p.brand,
        p.category,
        p.fragranceFamily,
        p.concentration,
        p.description,
        ...p.fragranceNotes,
        ...p.occasionTags,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }

    if (categoryLower && categoryLower !== "all") {
      if ((p.category || "").toLowerCase() !== categoryLower) return false;
    }

    if (familyLower && familyLower !== "all") {
      if ((p.fragranceFamily || "").toLowerCase() !== familyLower) return false;
    }

    if (concLower && concLower !== "all") {
      if ((p.concentration || "").toLowerCase() !== concLower) return false;
    }

    if (typeof params.minPrice === "number" && Number.isFinite(params.minPrice)) {
      if (p.sellingPrice < params.minPrice) return false;
    }
    if (typeof params.maxPrice === "number" && Number.isFinite(params.maxPrice)) {
      if (p.sellingPrice > params.maxPrice) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  switch (params.sort) {
    case "price-asc":
      sorted.sort((a, b) => a.sellingPrice - b.sellingPrice);
      break;
    case "price-desc":
      sorted.sort((a, b) => b.sellingPrice - a.sellingPrice);
      break;
    case "best-selling":
      sorted.sort(
        (a, b) =>
          (b.unitsSold || 0) - (a.unitsSold || 0) ||
          b.createdAt.localeCompare(a.createdAt)
      );
      break;
    case "newest":
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      break;
    case "featured":
    default:
      sorted.sort((a, b) => {
        const aRich = (a.imageUrl ? 2 : 0) + (a.fragranceNotes.length > 0 ? 1 : 0);
        const bRich = (b.imageUrl ? 2 : 0) + (b.fragranceNotes.length > 0 ? 1 : 0);
        if (bRich !== aRich) return bRich - aRich;
        return (b.unitsSold || 0) - (a.unitsSold || 0) || b.createdAt.localeCompare(a.createdAt);
      });
      break;
  }

  return sorted;
}

export function extractCatalogFacets(
  products: PublicStorefrontProduct[]
): StorefrontCatalogFacets {
  const categories = new Set<string>();
  const fragranceFamilies = new Set<string>();
  const concentrations = new Set<string>();
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = 0;

  for (const p of products) {
    if (p.category) categories.add(p.category);
    if (p.fragranceFamily) fragranceFamilies.add(p.fragranceFamily);
    if (p.concentration) concentrations.add(p.concentration);
    if (p.sellingPrice < minPrice) minPrice = p.sellingPrice;
    if (p.sellingPrice > maxPrice) maxPrice = p.sellingPrice;
  }

  return {
    categories: Array.from(categories).sort((a, b) => a.localeCompare(b)),
    fragranceFamilies: Array.from(fragranceFamilies).sort((a, b) => a.localeCompare(b)),
    concentrations: Array.from(concentrations).sort((a, b) => a.localeCompare(b)),
    minPrice: Number.isFinite(minPrice) ? minPrice : 0,
    maxPrice,
  };
}

export interface ScentVibeOption {
  id: string;
  label: string;
  subtitle: string;
  keywords: string[];
}

export const FRAGRANCE_FINDER_VIBES: ScentVibeOption[] = [
  {
    id: "fresh",
    label: "Fresh & Clean",
    subtitle: "Crisp citrus, aquatic, airy or aromatic accords",
    keywords: ["fresh", "citrus", "aquatic", "clean", "bergamot", "lemon", "marine", "green", "mint"],
  },
  {
    id: "sweet",
    label: "Sweet & Attractive",
    subtitle: "Vanilla, gourmand, fruity or luminous honeyed notes",
    keywords: ["sweet", "vanilla", "caramel", "gourmand", "fruity", "berry", "sugar", "praline", "tonka"],
  },
  {
    id: "woody",
    label: "Woody & Sophisticated",
    subtitle: "Cedar, sandalwood, vetiver, oakmoss or earthy elegance",
    keywords: ["woody", "wood", "cedar", "sandalwood", "vetiver", "moss", "patchouli", "leather"],
  },
  {
    id: "floral",
    label: "Floral & Elegant",
    subtitle: "Rose, jasmine, iris, peony or delicate white petals",
    keywords: ["floral", "rose", "jasmine", "iris", "peony", "lily", "neroli", "blossom"],
  },
  {
    id: "warm",
    label: "Warm & Sensual",
    subtitle: "Amber, musk, resinous warmth or spicy skin accords",
    keywords: ["warm", "amber", "musk", "spicy", "spice", "incense", "oriental", "saffron"],
  },
  {
    id: "commanding",
    label: "Strong & Commanding",
    subtitle: "Oud, deep extrait profiles or bold statement fragrances",
    keywords: ["oud", "intense", "extrait", "parfum", "tobacco", "smoky", "strong", "noir"],
  },
];

/**
 * Transparently scores active, in-stock products against customer preferences using ONLY recorded metadata.
 * Never invents missing fragrance attributes.
 */
export function recommendFragrances(
  products: PublicStorefrontProduct[],
  input: FragranceFinderInput,
  limit = 6
): FragranceRecommendation[] {
  const available = products.filter((p) => p.availableQuantity > 0 && p.sellingPrice > 0);
  const selectedVibes = (input.vibes || []).map((v) => v.toLowerCase());
  const selectedOccasions = (input.occasions || []).map((o) => o.toLowerCase());
  const targetFamily = input.fragranceFamily?.trim().toLowerCase() || "";
  const targetConcentration = input.concentration?.trim().toLowerCase() || "";
  const targetIntendedFor = input.intendedFor?.trim().toLowerCase() || "";
  const budgetMax =
    typeof input.budgetMax === "number" && input.budgetMax > 0 ? input.budgetMax : null;

  const scored: FragranceRecommendation[] = [];

  for (const product of available) {
    let score = 0;
    const reasons: string[] = [];

    const familyLower = (product.fragranceFamily || "").toLowerCase();
    const categoryLower = (product.category || "").toLowerCase();
    const concLower = (product.concentration || "").toLowerCase();
    const notesLower = product.fragranceNotes.map((n) => n.toLowerCase());
    const occasionsLower = product.occasionTags.map((t) => t.toLowerCase());
    const searchBlob = [
      product.name,
      product.category,
      product.fragranceFamily,
      product.description,
      ...product.fragranceNotes,
      ...product.occasionTags,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (budgetMax !== null) {
      if (product.sellingPrice <= budgetMax) {
        score += 20;
        reasons.push(`Within your GH₵${budgetMax.toFixed(0)} budget`);
      } else if (product.sellingPrice <= budgetMax * 1.15) {
        score += 5;
      } else {
        score -= 25;
      }
    }

    if (targetFamily && familyLower) {
      if (familyLower.includes(targetFamily) || targetFamily.includes(familyLower)) {
        score += 30;
        reasons.push(`Matches ${product.fragranceFamily} fragrance family`);
      }
    }

    if (targetConcentration && concLower) {
      if (concLower.includes(targetConcentration) || targetConcentration.includes(concLower)) {
        score += 18;
        reasons.push(`${product.concentration} concentration`);
      }
    }

    if (targetIntendedFor && targetIntendedFor !== "anyone") {
      if (
        categoryLower.includes(targetIntendedFor) ||
        searchBlob.includes(targetIntendedFor)
      ) {
        score += 15;
        reasons.push(`Listed under ${product.category || targetIntendedFor}`);
      }
    }

    for (const vibeId of selectedVibes) {
      const vibeDef = FRAGRANCE_FINDER_VIBES.find((v) => v.id === vibeId);
      if (!vibeDef) continue;
      const matchedKeywords = vibeDef.keywords.filter(
        (kw) =>
          familyLower.includes(kw) ||
          notesLower.some((n) => n.includes(kw)) ||
          searchBlob.includes(kw)
      );
      if (matchedKeywords.length > 0) {
        score += 22 + Math.min(8, matchedKeywords.length * 3);
        reasons.push(
          `Aligned with ${vibeDef.label} (${matchedKeywords.slice(0, 2).join(", ")})`
        );
      }
    }

    for (const occ of selectedOccasions) {
      const matchedOcc = occasionsLower.find((o) => o.includes(occ) || occ.includes(o));
      if (matchedOcc) {
        score += 20;
        reasons.push(`Tagged for ${matchedOcc}`);
      }
    }

    // Small tie-breaker for products with richer recorded metadata or real purchase popularity
    if (product.fragranceNotes.length > 0 || product.fragranceFamily) {
      score += 4;
    }
    if ((product.unitsSold || 0) > 0) {
      score += Math.min(6, product.unitsSold || 0);
    }

    if (reasons.length === 0 && (budgetMax === null || product.sellingPrice <= budgetMax)) {
      reasons.push("Currently available in Avencia inventory");
    }

    scored.push({
      product,
      score,
      reasons: Array.from(new Set(reasons)),
    });
  }

  scored.sort((a, b) => b.score - a.score || a.product.sellingPrice - b.product.sellingPrice);
  return scored.slice(0, limit);
}
