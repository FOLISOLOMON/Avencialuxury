import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCategoryName,
  getDepartmentForCategory,
  isBeautyCategory,
  isFragranceCategory,
  isFragranceFinderEligible,
  getDefaultSizeForCategory,
  getSizePresetsForCategory,
  getUnitLabelForCategory,
  detectSuggestedCategoryFromName,
  isProductProfileReady,
} from "../src/lib/catalog/product-taxonomy.ts";
import {
  extractCatalogFacets,
  filterAndSortStorefrontProducts,
  findClosestFragranceAlternatives,
  recommendFragrances,
  toPublicStorefrontProduct,
} from "../src/lib/storefront/catalog-core.ts";
import { getOptimizedProductImageUrl } from "../src/lib/media/cloudinary-core.ts";
import {
  buildStorefrontProductUrl,
  buildWhatsAppStatusCaption,
} from "../src/lib/storefront/urls.ts";

function buildMixedCatalog() {
  return [
    toPublicStorefrontProduct({
      id: "perf-1",
      name: "Vanilla Oud Elixir",
      brand: "Maison Avencia",
      category: "Perfumes",
      gender: "UNISEX",
      fragranceFamily: "Oud & Oriental",
      fragranceNotes: ["Vanilla", "Oud", "Amber"],
      concentration: "Extrait de Parfum",
      occasionTags: ["Evening"],
      description: "Warm vanilla and oud blend.",
      sellingPrice: 650,
      isActive: true,
      createdAt: "2026-12-10T00:00:00Z",
      availableQuantity: 4,
    }),
    toPublicStorefrontProduct({
      id: "deo-1",
      name: "Fresh Citrus Deodorant Spray",
      brand: "Dior",
      category: "Deodorants",
      gender: "MEN",
      fragranceFamily: "Fresh & Citrus",
      fragranceNotes: ["Bergamot", "Citrus"],
      concentration: "Body Mist",
      occasionTags: ["Daily"],
      description: "All-day crisp deodorant spray.",
      sellingPrice: 180,
      isActive: true,
      createdAt: "2026-12-11T00:00:00Z",
      availableQuantity: 10,
    }),
    toPublicStorefrontProduct({
      id: "gloss-1",
      name: "Vanilla Berry Lip Gloss",
      brand: "Avencia Beauty",
      category: "Lip Gloss",
      size: "8ml",
      shade: "Nude Rose",
      finish: "High Shine",
      fragranceNotes: ["Vanilla", "Vitamin E"],
      occasionTags: ["Daily", "Glossy Glam"],
      description: "Non-sticky mirror-shine vanilla gloss.",
      sellingPrice: 85,
      isActive: true,
      createdAt: "2026-12-12T00:00:00Z",
      availableQuantity: 15,
    }),
    toPublicStorefrontProduct({
      id: "liner-1",
      name: "Precision Velvet Lip Liner",
      brand: "Avencia Beauty",
      category: "Lip Liner",
      size: "1.2g",
      shade: "Espresso Brown",
      finish: "Matte",
      description: "Creamy long-wear brown lip liner.",
      sellingPrice: 60,
      isActive: true,
      createdAt: "2026-12-13T00:00:00Z",
      availableQuantity: 12,
    }),
  ];
}

describe("Multi-category taxonomy & helpers", () => {
  it("normalizes legacy category names and preserves custom categories", () => {
    assert.equal(normalizeCategoryName("Oils"), "Perfume Oils");
    assert.equal(normalizeCategoryName("Deodorants & Sprays"), "Deodorants");
    assert.equal(normalizeCategoryName("lip glosses"), "Lip Gloss");
    assert.equal(normalizeCategoryName("lipliner"), "Lip Liner");
    assert.equal(normalizeCategoryName("Hair Mist"), "Hair Mist");
    assert.equal(normalizeCategoryName(""), null);
  });

  it("maps categories accurately to departments and Fragrance Finder eligibility", () => {
    assert.equal(getDepartmentForCategory("Perfumes"), "FRAGRANCES");
    assert.equal(getDepartmentForCategory("Deodorants"), "FRAGRANCES");
    assert.equal(getDepartmentForCategory("Lip Gloss"), "BEAUTY");
    assert.equal(getDepartmentForCategory("Lip Liner"), "BEAUTY");
    assert.equal(getDepartmentForCategory("Lip Oil & Balm"), "BEAUTY");
    assert.equal(getDepartmentForCategory("Gift Sets"), "GIFTS_ACCESSORIES");
    assert.equal(getDepartmentForCategory("Custom Lash Serum"), "BEAUTY");

    assert.equal(isBeautyCategory("Lip Gloss"), true);
    assert.equal(isFragranceCategory("Deodorants"), true);
    assert.equal(isFragranceFinderEligible("Perfumes"), true);
    assert.equal(isFragranceFinderEligible("Deodorants"), true);
    assert.equal(isFragranceFinderEligible("Lip Gloss"), false);
    assert.equal(isFragranceFinderEligible("Lip Liner"), false);
    assert.equal(isFragranceFinderEligible("Gift Sets"), false);
  });

  it("returns category-specific defaults, presets, and unit labels", () => {
    assert.equal(getDefaultSizeForCategory("Perfumes"), "100ml");
    assert.equal(getDefaultSizeForCategory("Deodorants"), "150ml");
    assert.equal(getDefaultSizeForCategory("Lip Gloss"), "8ml");
    assert.equal(getDefaultSizeForCategory("Lip Liner"), "1.2g");

    assert.equal(getSizePresetsForCategory("Lip Gloss").includes("8ml"), true);
    assert.equal(getSizePresetsForCategory("Perfumes").includes("100ml"), true);

    assert.equal(getUnitLabelForCategory("Perfumes", true), "Bottles");
    assert.equal(getUnitLabelForCategory("Lip Gloss", true), "Pieces");
    assert.equal(getUnitLabelForCategory("Lip Liner", false), "Piece");
  });

  it("detects likely misclassified items filed under Perfumes", () => {
    assert.equal(
      detectSuggestedCategoryFromName("Fenty Gloss Bomb Lip Gloss", "Perfumes"),
      "Lip Gloss"
    );
    assert.equal(
      detectSuggestedCategoryFromName("Chocolate Brown Lip Liner", "Perfumes"),
      "Lip Liner"
    );
    assert.equal(
      detectSuggestedCategoryFromName("Nivea Fresh Deodorant", "Perfumes"),
      "Deodorants"
    );
    // Already properly categorized items should not be flagged
    assert.equal(
      detectSuggestedCategoryFromName("Fenty Gloss Bomb Lip Gloss", "Lip Gloss"),
      null
    );
  });

  it("evaluates profile readiness per department", () => {
    assert.equal(
      isProductProfileReady({
        category: "Lip Gloss",
        shade: "Nude Rose",
        description: "High shine gloss",
      }),
      true
    );
    assert.equal(
      isProductProfileReady({
        category: "Lip Gloss",
        description: "Missing shade and finish",
      }),
      false
    );
    assert.equal(
      isProductProfileReady({
        category: "Perfumes",
        gender: "UNISEX",
        fragranceFamily: "Oud & Oriental",
        description: "Rich oud perfume",
      }),
      true
    );
  });
});

describe("Storefront multi-category filtering & Fragrance Finder isolation", () => {
  it("filters by department, category, finish, and searches shade/finish", () => {
    const catalog = buildMixedCatalog();

    const beauty = filterAndSortStorefrontProducts(catalog, {
      department: "beauty",
    });
    assert.deepEqual(
      beauty.map((p) => p.id),
      ["gloss-1", "liner-1"]
    );

    const highShine = filterAndSortStorefrontProducts(catalog, {
      finish: "High Shine",
    });
    assert.deepEqual(
      highShine.map((p) => p.id),
      ["gloss-1"]
    );

    const byShade = filterAndSortStorefrontProducts(catalog, {
      search: "Espresso",
    });
    assert.deepEqual(
      byShade.map((p) => p.id),
      ["liner-1"]
    );

    const facets = extractCatalogFacets(catalog);
    assert.deepEqual(facets.departments, ["BEAUTY", "FRAGRANCES"]);
    assert.deepEqual(facets.finishes, ["High Shine", "Matte"]);
    assert.deepEqual(facets.categories, [
      "Deodorants",
      "Lip Gloss",
      "Lip Liner",
      "Perfumes",
    ]);
  });

  it("strictly excludes Lip Gloss and Lip Liner from Fragrance Finder recommendations and alternatives", () => {
    const catalog = buildMixedCatalog();
    // "Vanilla Berry Lip Gloss" contains "vanilla" and "berry" keywords and low price
    const sweetRecs = recommendFragrances(catalog, {
      vibes: ["sweet"],
      budgetMax: 1000,
    });
    assert.equal(
      sweetRecs.some((r) => r.product.category === "Lip Gloss" || r.product.category === "Lip Liner"),
      false
    );

    const alts = findClosestFragranceAlternatives(catalog, {
      vibes: ["sweet"],
      budgetMax: 120,
    });
    assert.equal(
      alts.some((r) => r.product.category === "Lip Gloss" || r.product.category === "Lip Liner"),
      false
    );
  });
});

describe("WhatsApp Status sharing helpers & OG transform", () => {
  it("generates a 1200x630 JPEG Cloudinary OG transform URL", () => {
    const raw =
      "https://res.cloudinary.com/demo-cloud/image/upload/v1700000000/avencia/products/vanilla-gloss.webp";
    const og = getOptimizedProductImageUrl(raw, "og");
    assert.equal(
      og,
      "https://res.cloudinary.com/demo-cloud/image/upload/f_jpg,q_auto:good,c_fill,g_auto,w_1200,h_630/v1700000000/avencia/products/vanilla-gloss.webp"
    );
  });

  it("builds valid storefront share URLs and WhatsApp Status captions", () => {
    const url = buildStorefrontProductUrl(
      {
        id: "gloss-1",
        name: "Vanilla Berry Lip Gloss",
        isActive: true,
        sellingPrice: 85,
      },
      "https://avencialuxury.vercel.app"
    );
    assert.equal(
      url,
      "https://avencialuxury.vercel.app/shop/vanilla-berry-lip-gloss--gloss-1"
    );

    const caption = buildWhatsAppStatusCaption(
      {
        name: "Vanilla Berry Lip Gloss",
        brand: "Avencia Beauty",
        shade: "Nude Rose",
        finish: "High Shine",
        size: "8ml",
        sellingPrice: 85,
        currency: "GHS",
      },
      url
    );
    assert.match(caption, /Vanilla Berry Lip Gloss/);
    assert.match(caption, /GH₵85\.00/);
    assert.match(caption, /Nude Rose/);
    assert.match(caption, /https:\/\/avencialuxury\.vercel\.app\/shop\/vanilla-berry-lip-gloss--gloss-1/);
  });
});
