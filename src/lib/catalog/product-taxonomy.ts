/**
 * Avencia Product Taxonomy — Single Source of Truth
 *
 * ZERO external or `@/` alias imports so this module can run directly in
 * Node.js (`node --test`), browser bundles, and Next.js server components.
 */

export type ProductDepartment = "FRAGRANCES" | "BEAUTY" | "GIFTS_ACCESSORIES";

export interface ProductCategoryGroup {
  department: ProductDepartment;
  label: string;
  categories: readonly string[];
}

export const PRODUCT_CATEGORY_GROUPS: readonly ProductCategoryGroup[] = [
  {
    department: "FRAGRANCES",
    label: "Fragrances",
    categories: ["Perfumes", "Perfume Oils", "Body Mists", "Deodorants"],
  },
  {
    department: "BEAUTY",
    label: "Lip & Beauty",
    categories: [
      "Lip Gloss",
      "Lip Liner",
      "Lip Oil & Balm",
      "Body Care",
      "Beauty & Makeup",
    ],
  },
  {
    department: "GIFTS_ACCESSORIES",
    label: "Gifts & Accessories",
    categories: ["Gift Sets", "Accessories"],
  },
] as const;

export const ALL_PRESET_CATEGORIES: readonly string[] = PRODUCT_CATEGORY_GROUPS.flatMap(
  (g) => g.categories
);

export const PRODUCT_FINISH_OPTIONS: readonly string[] = [
  "High Shine",
  "Shimmer",
  "Matte",
  "Velvet",
  "Plumping",
  "Creamy",
  "Sheer Tint",
  "Satin",
] as const;

export const BEAUTY_OCCASION_OPTIONS: readonly string[] = [
  "Daily",
  "Glossy Glam",
  "Office",
  "Date Night",
  "Special Event",
  "Gifting",
] as const;

export const FRAGRANCE_SIZE_PRESETS: readonly string[] = [
  "30ml",
  "50ml",
  "100ml",
  "150ml",
  "200ml",
  "Roll-on (6-12ml)",
] as const;

export const DEODORANT_SIZE_PRESETS: readonly string[] = [
  "50ml",
  "100ml",
  "150ml",
  "200ml",
  "250ml",
  "Standard",
] as const;

export const BEAUTY_SIZE_PRESETS: readonly string[] = [
  "3ml",
  "5ml",
  "6ml",
  "8ml",
  "10ml",
  "15ml",
  "1.2g",
  "Mini",
  "Standard",
] as const;

export const GENERAL_SIZE_PRESETS: readonly string[] = [
  "Standard",
  "Travel Set",
  "Gift Box",
  "Mini",
  "Large",
] as const;

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  oils: "Perfume Oils",
  "perfume oil": "Perfume Oils",
  "perfume oils": "Perfume Oils",
  deodorant: "Deodorants",
  deodorants: "Deodorants",
  "deodorants & sprays": "Deodorants",
  "deodorant & sprays": "Deodorants",
  perfume: "Perfumes",
  perfumes: "Perfumes",
  "body mist": "Body Mists",
  "body mists": "Body Mists",
  "lip gloss": "Lip Gloss",
  lipgloss: "Lip Gloss",
  "lip glosses": "Lip Gloss",
  "lip liner": "Lip Liner",
  lipliner: "Lip Liner",
  "lip liners": "Lip Liner",
  "lip oil": "Lip Oil & Balm",
  "lip balm": "Lip Oil & Balm",
  "lip oil & balm": "Lip Oil & Balm",
  "body care": "Body Care",
  "beauty & makeup": "Beauty & Makeup",
  "gift set": "Gift Sets",
  "gift sets": "Gift Sets",
  accessory: "Accessories",
  accessories: "Accessories",
};

const BEAUTY_KEYWORDS =
  /\b(lip\s*gloss|lipgloss|lip\s*liner|lipliner|lip\s*pencil|lip\s*oil|lip\s*balm|lipstick|gloss|liner|makeup|cosmetic|beauty|blush|mascara|concealer|foundation|powder|bronzer|highlighter|primer|eyeliner|brow|lotion|scrub|butter|body\s*care|skincare|serum|cream)\b/i;

const GIFTS_KEYWORDS = /\b(gift\s*set|gift\s*box|gifts?|accessor(y|ies)|bag|pouch|atomizer)\b/i;

export function normalizeCategoryName(category?: string | null): string | null {
  if (!category || typeof category !== "string") return null;
  const trimmed = category.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  const mapped = LEGACY_CATEGORY_MAP[trimmed.toLowerCase()];
  return mapped || trimmed;
}

export function getDepartmentForCategory(
  category?: string | null
): ProductDepartment {
  const normalized = normalizeCategoryName(category);
  if (!normalized) return "FRAGRANCES";
  const lower = normalized.toLowerCase();

  for (const group of PRODUCT_CATEGORY_GROUPS) {
    if (group.categories.some((c) => c.toLowerCase() === lower)) {
      return group.department;
    }
  }

  if (BEAUTY_KEYWORDS.test(lower)) return "BEAUTY";
  if (GIFTS_KEYWORDS.test(lower)) return "GIFTS_ACCESSORIES";
  return "FRAGRANCES";
}

export function getDepartmentLabel(department: ProductDepartment): string {
  switch (department) {
    case "BEAUTY":
      return "Lip & Beauty";
    case "GIFTS_ACCESSORIES":
      return "Gifts & Accessories";
    case "FRAGRANCES":
    default:
      return "Fragrances";
  }
}

export function isBeautyCategory(category?: string | null): boolean {
  return getDepartmentForCategory(category) === "BEAUTY";
}

export function isFragranceCategory(category?: string | null): boolean {
  return getDepartmentForCategory(category) === "FRAGRANCES";
}

/**
 * Strictly scopes the Fragrance Finder to fragrance-department products
 * so Lip Gloss, Lip Liner, Beauty, and Gift Sets/Accessories never appear.
 */
export function isFragranceFinderEligible(category?: string | null): boolean {
  return getDepartmentForCategory(category) === "FRAGRANCES";
}

export function getSizePresetsForCategory(
  category?: string | null
): readonly string[] {
  const normalized = normalizeCategoryName(category);
  const lower = (normalized || "").toLowerCase();
  if (lower === "deodorants") return DEODORANT_SIZE_PRESETS;
  if (lower === "body mists") return ["50ml", "100ml", "150ml", "200ml", "250ml"];
  if (lower === "perfume oils") return ["3ml", "6ml", "10ml", "12ml", "30ml", "Roll-on (6-12ml)"];
  const dept = getDepartmentForCategory(normalized);
  if (dept === "BEAUTY") return BEAUTY_SIZE_PRESETS;
  if (dept === "GIFTS_ACCESSORIES") return GENERAL_SIZE_PRESETS;
  return FRAGRANCE_SIZE_PRESETS;
}

export function getDefaultSizeForCategory(category?: string | null): string {
  const normalized = normalizeCategoryName(category);
  switch (normalized) {
    case "Perfumes":
      return "100ml";
    case "Perfume Oils":
      return "10ml";
    case "Deodorants":
      return "150ml";
    case "Body Mists":
      return "250ml";
    case "Lip Gloss":
      return "8ml";
    case "Lip Liner":
      return "1.2g";
    case "Lip Oil & Balm":
      return "6ml";
    case "Body Care":
      return "Standard";
    case "Beauty & Makeup":
      return "Standard";
    case "Gift Sets":
    case "Accessories":
      return "Standard";
    default:
      return isBeautyCategory(normalized) ? "Standard" : "100ml";
  }
}

export function getUnitLabelForCategory(
  category?: string | null,
  plural = false
): string {
  const normalized = normalizeCategoryName(category);
  const isBottle =
    normalized === "Perfumes" ||
    normalized === "Perfume Oils" ||
    normalized === "Body Mists";
  if (isBottle) return plural ? "Bottles" : "Bottle";
  return plural ? "Pieces" : "Piece";
}

/**
 * Detects likely misclassified items filed under Perfumes (or uncategorized).
 * Returns a suggested category when the product name clearly signals another category.
 */
export function detectSuggestedCategoryFromName(
  name: string,
  currentCategory?: string | null
): string | null {
  const trimmedName = String(name || "").trim();
  if (!trimmedName) return null;

  const normalizedCurrent = normalizeCategoryName(currentCategory);
  // Only flag products that are uncategorized or currently saved under "Perfumes".
  if (normalizedCurrent && normalizedCurrent !== "Perfumes") {
    return null;
  }

  const lower = trimmedName.toLowerCase();
  if (/\b(lip\s*gloss|lipgloss|gloss)\b/.test(lower)) return "Lip Gloss";
  if (/\b(lip\s*liner|lipliner|lip\s*pencil)\b/.test(lower)) return "Lip Liner";
  if (/\b(lip\s*oil|lip\s*balm)\b/.test(lower)) return "Lip Oil & Balm";
  if (/\b(deodorant|antiperspirant|body\s*spray|deo)\b/.test(lower)) return "Deodorants";
  if (/\b(body\s*mist)\b/.test(lower)) return "Body Mists";
  if (/\b(body\s*lotion|body\s*butter|body\s*scrub|body\s*cream)\b/.test(lower)) return "Body Care";
  if (/\b(perfume\s*oil|attar|roll[\s-]?on\s*oil)\b/.test(lower)) return "Perfume Oils";
  if (/\b(gift\s*set|gift\s*box)\b/.test(lower)) return "Gift Sets";
  return null;
}

export function isProductProfileReady(product: {
  category?: string | null;
  gender?: string | null;
  fragranceFamily?: string | null;
  shade?: string | null;
  finish?: string | null;
  description?: string | null;
}): boolean {
  const dept = getDepartmentForCategory(product.category);
  const hasDesc = Boolean(product.description && product.description.trim().length > 0);
  if (dept === "BEAUTY") {
    return Boolean((product.shade?.trim() || product.finish?.trim()) && hasDesc);
  }
  if (dept === "GIFTS_ACCESSORIES") {
    return hasDesc;
  }
  return Boolean(product.gender?.trim() && product.fragranceFamily?.trim() && hasDesc);
}
