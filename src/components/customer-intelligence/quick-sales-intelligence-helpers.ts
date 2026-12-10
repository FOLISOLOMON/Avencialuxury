export type QuickIntelligenceTab = "overview" | "preferences" | "requests" | "consent";

export interface QuickIntelligenceProductOption {
  id: string;
  name: string;
  brand?: string | null;
  size?: string | null;
  category?: string | null;
  fragranceFamily?: string | null;
  fragranceNotes?: string[] | null;
  concentration?: string | null;
  occasionTags?: string[] | null;
  sellingPrice?: number | string | null;
  remainingStock?: number | null;
  stockLevel?: number | null;
  isActive?: boolean;
}

export interface QuickPreferencesFormState {
  preferredBrandsCsv: string;
  fragranceFamiliesCsv: string;
  fragranceNotesCsv: string;
  concentrationsCsv: string;
  bottleSizesCsv: string;
  occasionsCsv: string;
  budgetMin: string;
  budgetMax: string;
  staffNotes: string;
}

export interface QuickRequestFormState {
  searchQuery: string;
  productId: string;
  priority: "NORMAL" | "HIGH";
  notifyOnRestock: boolean;
  notes: string;
}

export interface QuickConsentFormState {
  generalNewStockConsent: boolean;
  generalConsentNotes: string;
}

export const INITIAL_REQUEST_FORM_STATE: QuickRequestFormState = {
  searchQuery: "",
  productId: "",
  priority: "NORMAL",
  notifyOnRestock: false,
  notes: "",
};

/**
 * Split comma-separated text into clean, trimmed, case-insensitively deduplicated tokens.
 */
export function splitCsvTokens(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function joinCsvTokens(arr?: string[] | null): string {
  return Array.isArray(arr) ? arr.filter(Boolean).join(", ") : "";
}

/**
 * Toggle a suggestion token inside a comma-separated input string without duplicates.
 */
export function toggleCsvToken(csv: string, token: string): string {
  const cleanToken = token.trim();
  if (!cleanToken) return csv;
  const tokens = splitCsvTokens(csv);
  const exists = tokens.some((t) => t.toLowerCase() === cleanToken.toLowerCase());
  const next = exists
    ? tokens.filter((t) => t.toLowerCase() !== cleanToken.toLowerCase())
    : [...tokens, cleanToken];
  return next.join(", ");
}

/**
 * Derive non-fabricated metadata suggestion lists from existing active catalog products.
 */
export function extractProductMetadataSuggestions(
  products: readonly QuickIntelligenceProductOption[]
) {
  const collect = () => {
    const map = new Map<string, string>();
    return {
      add(val?: string | null) {
        if (!val || typeof val !== "string") return;
        const trimmed = val.trim();
        if (!trimmed) return;
        const key = trimmed.toLowerCase();
        if (!map.has(key)) map.set(key, trimmed);
      },
      values() {
        return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
      },
    };
  };

  const brands = collect();
  const fragranceFamilies = collect();
  const fragranceNotes = collect();
  const concentrations = collect();
  const bottleSizes = collect();
  const occasions = collect();

  for (const p of products) {
    if (p.isActive === false) continue;
    brands.add(p.brand);
    fragranceFamilies.add(p.fragranceFamily);
    concentrations.add(p.concentration);
    bottleSizes.add(p.size);
    if (Array.isArray(p.fragranceNotes)) {
      for (const note of p.fragranceNotes) fragranceNotes.add(note);
    }
    if (Array.isArray(p.occasionTags)) {
      for (const tag of p.occasionTags) occasions.add(tag);
    }
  }

  return {
    brands: brands.values(),
    fragranceFamilies: fragranceFamilies.values(),
    fragranceNotes: fragranceNotes.values(),
    concentrations: concentrations.values(),
    bottleSizes: bottleSizes.values(),
    occasions: occasions.values(),
  };
}

export interface ManualPreferencesPayload {
  manualPreferredBrands: string[];
  manualFragranceFamilies: string[];
  manualFragranceNotes: string[];
  manualConcentrations: string[];
  manualBottleSizes: string[];
  manualOccasions: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  staffNotes: string | null;
}

/**
 * Validate manual preference form fields against API Zod & domain rules
 * and build the PUT /preferences payload.
 */
export function buildManualPreferencesPayload(
  form: QuickPreferencesFormState
): ManualPreferencesPayload {
  let budgetMin: number | null = null;
  let budgetMax: number | null = null;

  if (form.budgetMin.trim() !== "") {
    const parsedMin = Number(form.budgetMin.trim());
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      throw new Error("Minimum budget must be a non-negative number.");
    }
    budgetMin = Math.round(parsedMin * 100) / 100;
  }

  if (form.budgetMax.trim() !== "") {
    const parsedMax = Number(form.budgetMax.trim());
    if (!Number.isFinite(parsedMax) || parsedMax < 0) {
      throw new Error("Maximum budget must be a non-negative number.");
    }
    budgetMax = Math.round(parsedMax * 100) / 100;
  }

  if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) {
    throw new Error("Minimum budget cannot exceed maximum budget.");
  }

  const trimmedNotes = form.staffNotes.trim();
  if (trimmedNotes.length > 2000) {
    throw new Error("Staff notes must be 2000 characters or fewer.");
  }

  return {
    manualPreferredBrands: splitCsvTokens(form.preferredBrandsCsv),
    manualFragranceFamilies: splitCsvTokens(form.fragranceFamiliesCsv),
    manualFragranceNotes: splitCsvTokens(form.fragranceNotesCsv),
    manualConcentrations: splitCsvTokens(form.concentrationsCsv),
    manualBottleSizes: splitCsvTokens(form.bottleSizesCsv),
    manualOccasions: splitCsvTokens(form.occasionsCsv),
    budgetMin,
    budgetMax,
    staffNotes: trimmedNotes || null,
  };
}

/**
 * Filter active products for request selection by name, brand, size, family, or concentration.
 */
export function filterProductsForRequestSearch(
  products: readonly QuickIntelligenceProductOption[],
  query: string
): QuickIntelligenceProductOption[] {
  const activeProducts = products.filter((p) => p.isActive !== false);
  const q = query.trim().toLowerCase();
  if (!q) return activeProducts;

  return activeProducts.filter((p) => {
    const haystack = [
      p.name,
      p.brand || "",
      p.size || "",
      p.fragranceFamily || "",
      p.concentration || "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

/**
 * Check whether the customer already has an ACTIVE request for the given product.
 */
export function hasActiveInterestForProduct(
  interests: readonly any[],
  productId: string
): boolean {
  if (!productId) return false;
  return interests.some(
    (item) =>
      item?.status === "ACTIVE" &&
      (item?.productId === productId || item?.product?.id === productId)
  );
}

/**
 * Map a server Customer Intelligence profile payload into controlled form states.
 * Consent defaults strictly to the customer's actual saved boolean (never auto-enabled).
 */
export function mapProfileToFormStates(profile: any): {
  preferences: QuickPreferencesFormState;
  consent: QuickConsentFormState;
} {
  const manual = profile?.manualPreferences || {};
  const consent = profile?.consent || {};

  return {
    preferences: {
      preferredBrandsCsv: joinCsvTokens(manual.preferredBrands),
      fragranceFamiliesCsv: joinCsvTokens(manual.fragranceFamilies),
      fragranceNotesCsv: joinCsvTokens(manual.fragranceNotes),
      concentrationsCsv: joinCsvTokens(manual.concentrations),
      bottleSizesCsv: joinCsvTokens(manual.bottleSizes),
      occasionsCsv: joinCsvTokens(manual.occasions),
      budgetMin:
        manual.budgetMin !== null && manual.budgetMin !== undefined
          ? String(manual.budgetMin)
          : "",
      budgetMax:
        manual.budgetMax !== null && manual.budgetMax !== undefined
          ? String(manual.budgetMax)
          : "",
      staffNotes: manual.staffNotes || "",
    },
    consent: {
      generalNewStockConsent: Boolean(consent.generalNewStockConsent),
      generalConsentNotes: consent.generalConsentNotes || "",
    },
  };
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<any>;
}>;

/**
 * Thin API client reusing the 6 existing Customer Intelligence & Product endpoints.
 */
export function createQuickIntelligenceApiClient(fetchFn: FetchLike) {
  async function parseResponse(
    res: { ok: boolean; status: number; json: () => Promise<any> },
    fallbackMessage: string
  ) {
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      const serverMsg = String(json?.error || fallbackMessage);
      if (res.status === 409 || serverMsg.includes("ACTIVE_INTEREST_EXISTS")) {
        throw new Error(
          "An active restock request already exists for this customer and perfume."
        );
      }
      throw new Error(serverMsg);
    }
    return json.data;
  }

  return {
    async loadProfileAndInterests(customerId: string) {
      const [profileRes, interestsRes] = await Promise.all([
        fetchFn(`/api/customer-intelligence/profiles/${encodeURIComponent(customerId)}`),
        fetchFn(
          `/api/customer-intelligence/interests?customerId=${encodeURIComponent(
            customerId
          )}&status=ALL`
        ),
      ]);

      const [profile, interests] = await Promise.all([
        parseResponse(profileRes, "Failed to load customer intelligence profile"),
        parseResponse(interestsRes, "Failed to load customer perfume requests"),
      ]);

      return { profile, interests: Array.isArray(interests) ? interests : [] };
    },

    async saveManualPreferences(customerId: string, payload: ManualPreferencesPayload) {
      const res = await fetchFn(
        `/api/customer-intelligence/profiles/${encodeURIComponent(customerId)}/preferences`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      return parseResponse(res, "Failed to save manual preferences");
    },

    async saveGeneralConsent(
      customerId: string,
      payload: { generalNewStockConsent: boolean; generalConsentNotes: string | null }
    ) {
      const res = await fetchFn(
        `/api/customer-intelligence/profiles/${encodeURIComponent(customerId)}/consent`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      return parseResponse(res, "Failed to save general consent");
    },

    async createProductRequest(payload: {
      customerId: string;
      productId: string;
      priority: "NORMAL" | "HIGH";
      source: "STAFF_RECORDED" | "CUSTOMER_REQUEST";
      notifyOnRestock: boolean;
      notes: string | null;
    }) {
      const res = await fetchFn("/api/customer-intelligence/interests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return parseResponse(res, "Failed to create perfume request");
    },

    async updateProductRequest(
      interestId: string,
      payload: {
        status?: "ACTIVE" | "FULFILLED" | "CANCELLED";
        priority?: "NORMAL" | "HIGH";
        notifyOnRestock?: boolean;
        notes?: string | null;
        cancelReason?: string | null;
      }
    ) {
      const res = await fetchFn(
        `/api/customer-intelligence/interests/${encodeURIComponent(interestId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      return parseResponse(res, "Failed to update perfume request");
    },

    async loadProducts(): Promise<QuickIntelligenceProductOption[]> {
      const res = await fetchFn("/api/products");
      const data = await parseResponse(res, "Failed to load products catalog");
      return Array.isArray(data) ? data : [];
    },
  };
}
