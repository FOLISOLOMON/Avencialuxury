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

const AutofillSchema = z.object({
  name: z.string().trim().min(2, "Product name is required").max(160),
  brand: z.string().trim().max(100).optional().nullable(),
  category: z.string().trim().max(80).optional().nullable(),
  size: z.string().trim().max(40).optional().nullable(),
  concentration: z.string().trim().max(60).optional().nullable(),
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
          error: parsed.error.issues[0]?.message || "Invalid perfume details.",
        },
        { status: 400 }
      );
    }

    const { name, brand, category, size, concentration } = parsed.data;

    const prompt = [
      "You are a Master Perfumer and editorial copywriter for Avencia Luxury Fragrances (Accra, Ghana).",
      "Generate an accurate luxury storefront scent profile in strict JSON for this fragrance.",
      `Perfume Name: ${name}`,
      brand ? `Brand: ${brand}` : "",
      category ? `Category: ${category}` : "",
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

    const ai = getGeminiClient();
    const model = getGeminiModel();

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
