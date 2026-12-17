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
  gender?: string | null;
  longevity?: string | null;
  sillage?: string | null;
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
    gender: normalizeGenderToken(raw.gender) || null,
    longevity: raw.longevity || null,
    sillage: raw.sillage || null,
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

function normalizeGenderToken(input: string | null | undefined): "MEN" | "WOMEN" | "UNISEX" | null {
  if (!input || !input.trim()) return null;
  const val = input.trim().toLowerCase();
  if (
    val === "unisex" ||
    val === "both" ||
    val === "both genders" ||
    val === "all" ||
    val === "shared"
  ) {
    return "UNISEX";
  }
  if (/\bwomen\b|\bwoman\b|\bfemale\b|\bher\b|\bladies\b/.test(val)) {
    return "WOMEN";
  }
  if (/\bmen\b|\bman\b|\bmale\b|\bhim\b|\bmasculine\b/.test(val)) {
    return "MEN";
  }
  return null;
}

export interface StorefrontCatalogFilterParams {
  search?: string;
  category?: string;
  fragranceFamily?: string;
  concentration?: string;
  gender?: string;
  brand?: string;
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
  const targetGender = normalizeGenderToken(params.gender);
  const brandLower = params.brand?.trim().toLowerCase() || "";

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
        p.gender,
        p.longevity,
        p.sillage,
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

    if (targetGender) {
      const productGender = normalizeGenderToken(p.gender) || normalizeGenderToken(p.category);
      if (productGender !== targetGender) return false;
    }

    if (brandLower && brandLower !== "all") {
      if ((p.brand || "").toLowerCase() !== brandLower) return false;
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
  const brands = new Set<string>();
  const genders = new Set<string>();
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = 0;

  for (const p of products) {
    if (p.category) categories.add(p.category);
    if (p.fragranceFamily) fragranceFamilies.add(p.fragranceFamily);
    if (p.concentration) concentrations.add(p.concentration);
    if (p.brand) brands.add(p.brand);
    const g = normalizeGenderToken(p.gender) || normalizeGenderToken(p.category);
    if (g) genders.add(g);
    if (p.sellingPrice < minPrice) minPrice = p.sellingPrice;
    if (p.sellingPrice > maxPrice) maxPrice = p.sellingPrice;
  }

  return {
    categories: Array.from(categories).sort((a, b) => a.localeCompare(b)),
    fragranceFamilies: Array.from(fragranceFamilies).sort((a, b) => a.localeCompare(b)),
    concentrations: Array.from(concentrations).sort((a, b) => a.localeCompare(b)),
    brands: Array.from(brands).sort((a, b) => a.localeCompare(b)),
    genders: Array.from(genders).sort((a, b) => a.localeCompare(b)),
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

function resolveProductGenderForFinder(product: PublicStorefrontProduct): "MEN" | "WOMEN" | "UNISEX" | null {
  return (
    normalizeGenderToken(product.gender) ||
    normalizeGenderToken(product.category) ||
    normalizeGenderToken([product.name, product.description].filter(Boolean).join(" "))
  );
}

/**
 * Transparently scores active, in-stock products against customer preferences using ONLY recorded metadata.
 * Enforces hard gender, budget, and active preference matching so non-matching perfumes are never dumped.
 */
export function recommendFragrances(
  products: PublicStorefrontProduct[],
  input: FragranceFinderInput,
  limit = 6
): FragranceRecommendation[] {
  const available = products.filter((p) => p.availableQuantity > 0 && p.sellingPrice > 0);
  const selectedVibes = (input.vibes || []).map((v) => v.toLowerCase()).filter(Boolean);
  const selectedOccasions = (input.occasions || []).map((o) => o.toLowerCase()).filter(Boolean);
  const targetFamily = input.fragranceFamily?.trim().toLowerCase() || "";
  const targetConcentration = input.concentration?.trim().toLowerCase() || "";
  const targetLongevity = input.longevity?.trim().toLowerCase() || "";
  const targetGender = normalizeGenderToken(input.intendedFor);
  const budgetMax =
    typeof input.budgetMax === "number" && input.budgetMax > 0 ? input.budgetMax : null;

  const hasScentPreferences =
    selectedVibes.length > 0 ||
    selectedOccasions.length > 0 ||
    Boolean(targetFamily) ||
    Boolean(targetConcentration) ||
    Boolean(targetLongevity);

  const hasAnyCriteria = hasScentPreferences || Boolean(targetGender) || budgetMax !== null;
  if (!hasAnyCriteria) {
    return [];
  }

  const scored: FragranceRecommendation[] = [];

  for (const product of available) {
    // Hard budget constraint
    if (budgetMax !== null && product.sellingPrice > budgetMax) {
      continue;
    }

    // Hard gender compatibility constraint
    const productGender = resolveProductGenderForFinder(product);
    if (targetGender) {
      if (targetGender === "MEN" && productGender !== "MEN" && productGender !== "UNISEX") {
        continue;
      }
      if (targetGender === "WOMEN" && productGender !== "WOMEN" && productGender !== "UNISEX") {
        continue;
      }
      if (targetGender === "UNISEX" && productGender !== "UNISEX") {
        continue;
      }
    }

    let score = 0;
    let scentMatches = 0;
    const reasons: string[] = [];

    const familyLower = (product.fragranceFamily || "").toLowerCase();
    const concLower = (product.concentration || "").toLowerCase();
    const longevityLower = (product.longevity || "").toLowerCase();
    const notesLower = product.fragranceNotes.map((n) => n.toLowerCase());
    const occasionsLower = product.occasionTags.map((t) => t.toLowerCase());
    const searchBlob = [
      product.name,
      product.brand,
      product.category,
      product.fragranceFamily,
      product.description,
      ...product.fragranceNotes,
      ...product.occasionTags,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    if (targetGender) {
      if (productGender === targetGender) {
        score += 18;
        reasons.push(
          targetGender === "MEN"
            ? "Profiled for men"
            : targetGender === "WOMEN"
              ? "Profiled for women"
              : "Unisex profile"
        );
      } else if (productGender === "UNISEX") {
        score += 10;
        reasons.push("Unisex fragrance suitable for your selection");
      }
    }

    if (budgetMax !== null) {
      score += 16;
      reasons.push(`Within your GH₵${budgetMax.toFixed(0)} budget`);
    }

    if (targetFamily && familyLower) {
      if (familyLower.includes(targetFamily) || targetFamily.includes(familyLower)) {
        score += 30;
        scentMatches += 1;
        reasons.push(`Matches ${product.fragranceFamily} fragrance family`);
      }
    }

    if (targetConcentration && concLower) {
      if (concLower.includes(targetConcentration) || targetConcentration.includes(concLower)) {
        score += 18;
        scentMatches += 1;
        reasons.push(`${product.concentration} concentration`);
      }
    }

    if (targetLongevity && longevityLower) {
      if (longevityLower.includes(targetLongevity) || targetLongevity.includes(longevityLower)) {
        score += 14;
        scentMatches += 1;
        reasons.push(`${product.longevity} wear`);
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
        scentMatches += 1;
        reasons.push(
          `Aligned with ${vibeDef.label} (${matchedKeywords.slice(0, 2).join(", ")})`
        );
      }
    }

    for (const occ of selectedOccasions) {
      const occRegex = new RegExp(`\\b${occ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const matchedOcc = occasionsLower.find(
        (o) => o.includes(occ) || occ.includes(o) || occRegex.test(o)
      );
      const descriptionHasOcc = occRegex.test(product.description || "");
      if (matchedOcc || descriptionHasOcc) {
        score += 20;
        scentMatches += 1;
        reasons.push(`Ideal for ${matchedOcc || occ}`);
      }
    }

    // If the shopper selected scent preferences, require at least one genuine scent match.
    if (hasScentPreferences && scentMatches === 0) {
      continue;
    }

    if (reasons.length === 0) {
      continue;
    }

    // Small tie-breaker for products with richer recorded metadata or real purchase popularity
    if (product.fragranceNotes.length > 0 || product.fragranceFamily) {
      score += 4;
    }
    if ((product.unitsSold || 0) > 0) {
      score += Math.min(6, product.unitsSold || 0);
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

/**
 * Finds clearly labeled closest alternatives only when exact Fragrance Finder filters return no matches.
 */
export function findClosestFragranceAlternatives(
  products: PublicStorefrontProduct[],
  input: FragranceFinderInput,
  limit = 3
): FragranceRecommendation[] {
  const available = products.filter((p) => p.availableQuantity > 0 && p.sellingPrice > 0);
  const selectedVibes = (input.vibes || []).map((v) => v.toLowerCase()).filter(Boolean);
  const targetFamily = input.fragranceFamily?.trim().toLowerCase() || "";
  const targetGender = normalizeGenderToken(input.intendedFor);
  const budgetMax =
    typeof input.budgetMax === "number" && input.budgetMax > 0 ? input.budgetMax : null;

  const scored: FragranceRecommendation[] = [];

  for (const product of available) {
    const productGender = resolveProductGenderForFinder(product);
    // Keep explicit opposing-gender items excluded even in closest alternatives
    if (targetGender === "MEN" && productGender === "WOMEN") continue;
    if (targetGender === "WOMEN" && productGender === "MEN") continue;

    let score = 0;
    const reasons: string[] = [];

    if (budgetMax !== null && product.sellingPrice <= budgetMax * 1.25) {
      score += product.sellingPrice <= budgetMax ? 15 : 8;
      reasons.push(
        product.sellingPrice <= budgetMax
          ? `Within GH₵${budgetMax.toFixed(0)} budget`
          : `Close to your GH₵${budgetMax.toFixed(0)} budget`
      );
    }

    const familyLower = (product.fragranceFamily || "").toLowerCase();
    if (targetFamily && familyLower && (familyLower.includes(targetFamily) || targetFamily.includes(familyLower))) {
      score += 20;
      reasons.push(`Shares ${product.fragranceFamily} family`);
    }

    for (const vibeId of selectedVibes) {
      const vibeDef = FRAGRANCE_FINDER_VIBES.find((v) => v.id === vibeId);
      if (!vibeDef) continue;
      const notesLower = product.fragranceNotes.map((n) => n.toLowerCase());
      const blob = [product.name, product.fragranceFamily, product.description, ...product.fragranceNotes]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (vibeDef.keywords.some((kw) => familyLower.includes(kw) || notesLower.some((n) => n.includes(kw)) || blob.includes(kw))) {
        score += 14;
        reasons.push(`Similar ${vibeDef.label.toLowerCase()} accord`);
      }
    }

    if (targetGender && productGender === targetGender) {
      score += 10;
      reasons.push(targetGender === "MEN" ? "Profiled for men" : targetGender === "WOMEN" ? "Profiled for women" : "Unisex");
    } else if (productGender === "UNISEX" && (targetGender === "MEN" || targetGender === "WOMEN")) {
      score += 6;
      reasons.push("Versatile unisex profile");
    }

    if (score > 0 && reasons.length > 0) {
      scored.push({
        product,
        score,
        reasons: Array.from(new Set(reasons)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.product.sellingPrice - b.product.sellingPrice);
  return scored.slice(0, limit);
}
