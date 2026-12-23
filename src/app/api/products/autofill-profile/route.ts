import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import {
  formatGeminiError,
  getGeminiClient,
  getGeminiModel,
  isGeminiConfigured,
} from "@/lib/ai/gemini";
import {
  PRODUCT_CONCENTRATIONS,
  PRODUCT_FRAGRANCE_FAMILIES,
  PRODUCT_GENDERS,
  PRODUCT_LONGEVITY_OPTIONS,
  PRODUCT_OCCASION_OPTIONS,
  PRODUCT_SILLAGE_OPTIONS,
  normalizeProductGender,
} from "@/lib/storefront/fragrance-taxonomy";
import {
  BEAUTY_OCCASION_OPTIONS,
  PRODUCT_FINISH_OPTIONS,
  detectSuggestedCategoryFromName,
  getDepartmentForCategory,
  normalizeCategoryName,
} from "@/lib/catalog/product-taxonomy";

const AutofillSchema = z.object({
  name: z.string().trim().min(2, "Product name is required").max(160),
  brand: z.string().trim().max(100).optional().nullable(),
  category: z.string().trim().max(80).optional().nullable(),
  size: z.string().trim().max(40).optional().nullable(),
  concentration: z.string().trim().max(60).optional().nullable(),
  shade: z.string().trim().max(80).optional().nullable(),
  finish: z.string().trim().max(60).optional().nullable(),
});

function pickAllowlisted(
  value: unknown,
  allowlist: readonly string[],
  fallback = ""
): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  const exact = allowlist.find(
    (item) => item.toLowerCase() === trimmed.toLowerCase()
  );
  if (exact) return exact;
  const partial = allowlist.find(
    (item) =>
      item.toLowerCase().includes(trimmed.toLowerCase()) ||
      trimmed.toLowerCase().includes(item.toLowerCase())
  );
  return partial || fallback;
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, {
      allowedRoles: ["OWNER"],
    });
    if (errorResponse) return errorResponse;

    if (!isGeminiConfigured()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "AI Auto-Fill requires GEMINI_API_KEY in server configuration.",
        },
        { status: 503 }
      );
    }

    const body = await request.json();
    const parsed = AutofillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid product details.",
        },
        { status: 400 }
      );
    }

    const { name, brand, category, size, concentration, shade, finish } =
      parsed.data;

    const normalizedCategory =
      normalizeCategoryName(category) ||
      detectSuggestedCategoryFromName(name) ||
      "Perfumes";
    const department = getDepartmentForCategory(normalizedCategory);

    const ai = getGeminiClient();
    const model = getGeminiModel();

    if (department === "BEAUTY") {
      const prompt = [
        "You are a Luxury Beauty & Cosmetics Copywriter for Avencia Luxury (Accra, Ghana).",
        "Generate an accurate luxury storefront beauty profile in strict JSON for this product.",
        `Product Name: ${name}`,
        `Category: ${normalizedCategory}`,
        brand ? `Brand: ${brand}` : "",
        size ? `Size / Net Weight: ${size}` : "",
        shade ? `Shade Hint: ${shade}` : "",
        finish ? `Finish Hint: ${finish}` : "",
        "",
        "Return ONLY valid JSON with these exact keys:",
        "- shade: concise shade/color name inferred from product name or hint (e.g. \"Crystal Clear\", \"Nude Rose\", \"Espresso Brown\"), or \"\" if unknown",
        `- finish: strictly one of ${JSON.stringify(PRODUCT_FINISH_OPTIONS)}`,
        "- fragranceNotes: array of 2 to 5 key ingredients, formula benefits, or flavor notes (e.g. [\"Vitamin E\", \"Jojoba Oil\", \"Vanilla\"])",
        `- occasionTags: array of 2 to 4 values chosen from ${JSON.stringify(BEAUTY_OCCASION_OPTIONS)}`,
        "- description: 1 to 2 editorial luxury sentences describing the wear, look, and feel (max 240 characters, no prices or stock mentions).",
      ]
        .filter(Boolean)
        .join("\n");

      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      });

      const rawText = response.text?.trim() || "";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return NextResponse.json(
          {
            success: false,
            error: "Could not parse beauty profile suggestion from AI response.",
          },
          { status: 502 }
        );
      }

      const rawJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const resolvedShade =
        (typeof rawJson.shade === "string" && rawJson.shade.trim()) ||
        shade?.trim() ||
        "";
      const resolvedFinish = pickAllowlisted(
        rawJson.finish,
        PRODUCT_FINISH_OPTIONS,
        pickAllowlisted(finish || "", PRODUCT_FINISH_OPTIONS, "High Shine")
      );
      const fragranceNotes = Array.isArray(rawJson.fragranceNotes)
        ? rawJson.fragranceNotes
            .map((item) => (typeof item === "string" ? item.trim() : ""))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      const occasionTags = Array.isArray(rawJson.occasionTags)
        ? Array.from(
            new Set(
              rawJson.occasionTags
                .map((item) => pickAllowlisted(item, BEAUTY_OCCASION_OPTIONS))
                .filter(Boolean)
            )
          ).slice(0, 4)
        : [];
      const description =
        typeof rawJson.description === "string"
          ? rawJson.description.trim().slice(0, 280)
          : "";

      return NextResponse.json({
        success: true,
        data: {
          department,
          shade: resolvedShade,
          finish: resolvedFinish,
          fragranceNotes,
          occasionTags,
          description,
          gender: null,
          fragranceFamily: null,
          concentration: null,
          longevity: null,
          sillage: null,
        },
      });
    }

    if (department === "GIFTS_ACCESSORIES") {
      const prompt = [
        "You are an editorial copywriter for Avencia Luxury (Accra, Ghana).",
        "Generate a concise storefront product profile in strict JSON for this gift set or accessory.",
        `Product Name: ${name}`,
        `Category: ${normalizedCategory}`,
        brand ? `Brand: ${brand}` : "",
        size ? `Size: ${size}` : "",
        "",
        "Return ONLY valid JSON with these exact keys:",
        `- occasionTags: array of 2 to 4 values chosen from ${JSON.stringify(BEAUTY_OCCASION_OPTIONS)}`,
        "- description: 1 to 2 editorial luxury sentences describing the item and gifting appeal (max 240 characters, no prices or stock mentions).",
      ]
        .filter(Boolean)
        .join("\n");

      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      });

      const rawText = response.text?.trim() || "";
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return NextResponse.json(
          {
            success: false,
            error: "Could not parse product profile suggestion from AI response.",
          },
          { status: 502 }
        );
      }

      const rawJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const occasionTags = Array.isArray(rawJson.occasionTags)
        ? Array.from(
            new Set(
              rawJson.occasionTags
                .map((item) => pickAllowlisted(item, BEAUTY_OCCASION_OPTIONS))
                .filter(Boolean)
            )
          ).slice(0, 4)
        : [];
      const description =
        typeof rawJson.description === "string"
          ? rawJson.description.trim().slice(0, 280)
          : "";

      return NextResponse.json({
        success: true,
        data: {
          department,
          occasionTags,
          description,
          gender: null,
          fragranceFamily: null,
          concentration: null,
          longevity: null,
          sillage: null,
        },
      });
    }

    const prompt = [
      "You are a Master Perfumer and editorial copywriter for Avencia Luxury Fragrances (Accra, Ghana).",
      "Generate an accurate luxury storefront scent profile in strict JSON for this fragrance.",
      `Fragrance Name: ${name}`,
      brand ? `Brand: ${brand}` : "",
      `Category: ${normalizedCategory}`,
      size ? `Size: ${size}` : "",
      concentration ? `Concentration Hint: ${concentration}` : "",
      "",
      "Return ONLY valid JSON with these exact keys:",
      `- gender: strictly one of ${JSON.stringify(PRODUCT_GENDERS)}`,
      `- fragranceFamily: strictly one of ${JSON.stringify(PRODUCT_FRAGRANCE_FAMILIES)}`,
      `- concentration: strictly one of ${JSON.stringify(PRODUCT_CONCENTRATIONS)}`,
      `- longevity: strictly one of ${JSON.stringify(PRODUCT_LONGEVITY_OPTIONS)}`,
      `- sillage: strictly one of ${JSON.stringify(PRODUCT_SILLAGE_OPTIONS)}`,
      "- fragranceNotes: array of 3 to 6 concise scent notes (e.g. [\"Bergamot\", \"Ambroxan\", \"Cedarwood\"])",
      `- occasionTags: array of 2 to 4 values chosen from ${JSON.stringify(PRODUCT_OCCASION_OPTIONS)}`,
      "- description: 1 to 2 editorial luxury sentences describing the scent character (max 240 characters, no prices or stock mentions).",
    ]
      .filter(Boolean)
      .join("\n");

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text?.trim() || "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json(
        {
          success: false,
          error: "Could not parse scent profile suggestion from AI response.",
        },
        { status: 502 }
      );
    }

    const rawJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

    const gender =
      normalizeProductGender(
        typeof rawJson.gender === "string" ? rawJson.gender : ""
      ) || "UNISEX";
    const fragranceFamily = pickAllowlisted(
      rawJson.fragranceFamily,
      PRODUCT_FRAGRANCE_FAMILIES,
      "Woody & Spicy"
    );
    const resolvedConcentration = pickAllowlisted(
      rawJson.concentration,
      PRODUCT_CONCENTRATIONS,
      pickAllowlisted(concentration || "", PRODUCT_CONCENTRATIONS, "Eau de Parfum")
    );
    const longevity = pickAllowlisted(
      rawJson.longevity,
      PRODUCT_LONGEVITY_OPTIONS,
      "Long Lasting (6-10 hrs)"
    );
    const sillage = pickAllowlisted(
      rawJson.sillage,
      PRODUCT_SILLAGE_OPTIONS,
      "Moderate"
    );

    const fragranceNotes = Array.isArray(rawJson.fragranceNotes)
      ? rawJson.fragranceNotes
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const occasionTags = Array.isArray(rawJson.occasionTags)
      ? Array.from(
          new Set(
            rawJson.occasionTags
              .map((item) => pickAllowlisted(item, PRODUCT_OCCASION_OPTIONS))
              .filter(Boolean)
          )
        ).slice(0, 4)
      : [];

    const description =
      typeof rawJson.description === "string"
        ? rawJson.description.trim().slice(0, 280)
        : "";

    return NextResponse.json({
      success: true,
      data: {
        department,
        gender,
        fragranceFamily,
        concentration: resolvedConcentration,
        longevity,
        sillage,
        fragranceNotes,
        occasionTags,
        description,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    const status =
      formatted.code === "MISSING_API_KEY"
        ? 503
        : formatted.code === "QUOTA_EXCEEDED" ||
            formatted.code === "RATE_LIMITED"
          ? 429
          : 502;
    return NextResponse.json(
      { success: false, error: formatted.message },
      { status }
    );
  }
}
