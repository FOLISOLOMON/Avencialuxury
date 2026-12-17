export const PRODUCT_GENDERS = [
  "MEN",
  "WOMEN",
  "UNISEX",
] as const;

export type ProductGender = (typeof PRODUCT_GENDERS)[number];

export const PRODUCT_FRAGRANCE_FAMILIES = [
  "Fresh & Citrus",
  "Woody & Spicy",
  "Sweet & Gourmand",
  "Floral",
  "Oud & Oriental",
] as const;

export const PRODUCT_CONCENTRATIONS = [
  "Eau de Parfum",
  "Eau de Toilette",
  "Extrait de Parfum",
  "Body Mist",
  "Oil",
] as const;

export const PRODUCT_LONGEVITY_OPTIONS = [
  "Moderate (4-6 hrs)",
  "Long Lasting (6-10 hrs)",
  "Eternal (10+ hrs)",
] as const;

export const PRODUCT_SILLAGE_OPTIONS = [
  "Intimate",
  "Moderate",
  "Strong",
] as const;

export const PRODUCT_OCCASION_OPTIONS = [
  "Daily",
  "Office",
  "Evening",
  "Special Event",
  "Hot Weather",
  "Date Night",
  "Signature",
] as const;

export function normalizeProductGender(
  input: string | null | undefined
): ProductGender | null {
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

  // Match female/women tokens strictly before men tokens so "women" never matches "men".
  if (/\bwomen\b|\bwoman\b|\bfemale\b|\bher\b|\bladies\b/.test(val)) {
    return "WOMEN";
  }

  if (/\bmen\b|\bman\b|\bmale\b|\bhim\b|\bmasculine\b/.test(val)) {
    return "MEN";
  }

  return null;
}

export function formatGenderLabel(gender: string | null | undefined): string | null {
  const normalized = normalizeProductGender(gender);
  if (normalized === "MEN") return "For Men";
  if (normalized === "WOMEN") return "For Women";
  if (normalized === "UNISEX") return "Unisex";
  return null;
}
