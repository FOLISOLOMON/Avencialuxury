import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractCatalogFacets,
  filterAndSortStorefrontProducts,
  findClosestFragranceAlternatives,
  recommendFragrances,
  toPublicStorefrontProduct,
} from "../src/lib/storefront/catalog-core.ts";
import {
  formatGenderLabel,
  normalizeProductGender,
} from "../src/lib/storefront/fragrance-taxonomy.ts";
import { isStorefrontPublicPath } from "../src/lib/storefront/routes.ts";

function buildSampleCatalog() {
  return [
    toPublicStorefrontProduct({
      id: "men-fresh",
      name: "Dior Sauvage EDP",
      brand: "Dior",
      category: "Perfumes",
      gender: "MEN",
      fragranceFamily: "Fresh & Citrus",
      fragranceNotes: ["Bergamot", "Ambroxan", "Pepper"],
      concentration: "Eau de Parfum",
      occasionTags: ["Daily", "Office"],
      longevity: "Long Lasting (6-10 hrs)",
      sillage: "Strong",
      description: "Crisp Calabrian bergamot anchored by magnetic ambroxan.",
      sellingPrice: 950,
      isActive: true,
      createdAt: "2026-12-10T00:00:00Z",
      availableQuantity: 5,
    }),
    toPublicStorefrontProduct({
      id: "women-floral",
      name: "Libre Intense",
      brand: "YSL",
      category: "Perfumes",
      gender: "WOMEN",
      fragranceFamily: "Floral",
      fragranceNotes: ["Orange Blossom", "Lavender", "Vanilla"],
      concentration: "Eau de Parfum",
      occasionTags: ["Evening", "Date Night"],
      longevity: "Long Lasting (6-10 hrs)",
      sillage: "Strong",
      description: "Luminous white floral wrapped in warm Madagascar vanilla.",
      sellingPrice: 820,
      isActive: true,
      createdAt: "2026-12-11T00:00:00Z",
      availableQuantity: 4,
    }),
    toPublicStorefrontProduct({
      id: "unisex-oud",
      name: "Oud Silk Atelier",
      brand: "Maison Avencia",
      category: "Perfumes",
      gender: "UNISEX",
      fragranceFamily: "Oud & Oriental",
      fragranceNotes: ["Oud", "Saffron", "Amber"],
      concentration: "Extrait de Parfum",
      occasionTags: ["Special Event", "Evening"],
      longevity: "Eternal (10+ hrs)",
      sillage: "Strong",
      description: "Resinous oud layered with saffron and spiced amber.",
      sellingPrice: 600,
      isActive: true,
      createdAt: "2026-12-12T00:00:00Z",
      availableQuantity: 3,
    }),
    toPublicStorefrontProduct({
      id: "women-budget-sweet",
      name: "Vanilla Velvet Mist",
      brand: "Maison Avencia",
      category: "Body Mists",
      gender: "WOMEN",
      fragranceFamily: "Sweet & Gourmand",
      fragranceNotes: ["Vanilla", "Caramel", "Pear"],
      concentration: "Body Mist",
      occasionTags: ["Daily", "Hot Weather"],
      longevity: "Moderate (4-6 hrs)",
      sillage: "Intimate",
      description: "Light caramel vanilla mist for warm Accra afternoons.",
      sellingPrice: 220,
      isActive: true,
      createdAt: "2026-12-13T00:00:00Z",
      availableQuantity: 8,
    }),
  ];
}

describe("Storefront Readiness & Fragrance Finder Accuracy", () => {
  it("treats legal and trust pages as public storefront routes", () => {
    for (const route of [
      "/privacy",
      "/terms",
      "/shipping-returns",
      "/faq",
      "/about",
    ]) {
      assert.equal(isStorefrontPublicPath(route), true, `${route} should be public`);
    }
    assert.equal(isStorefrontPublicPath("/dashboard"), false);
  });

  it("normalizes gender safely without substring collision on women vs men", () => {
    assert.equal(normalizeProductGender("women"), "WOMEN");
    assert.equal(normalizeProductGender("For Women"), "WOMEN");
    assert.equal(normalizeProductGender("men"), "MEN");
    assert.equal(normalizeProductGender("For Men"), "MEN");
    assert.equal(normalizeProductGender("both genders"), "UNISEX");
    assert.equal(normalizeProductGender("Unisex"), "UNISEX");
    assert.equal(normalizeProductGender(""), null);

    assert.equal(formatGenderLabel("MEN"), "For Men");
    assert.equal(formatGenderLabel("women"), "For Women");
    assert.equal(formatGenderLabel("UNISEX"), "Unisex");
  });

  it("returns [] when no Fragrance Finder criteria are selected instead of dumping catalog", () => {
    const products = buildSampleCatalog();
    assert.deepEqual(recommendFragrances(products, {}), []);
    assert.deepEqual(
      recommendFragrances(products, {
        vibes: [],
        occasions: [],
        intendedFor: "anyone",
        budgetMax: null,
      }),
      []
    );
  });

  it("enforces hard gender compatibility, unisex sharing, and hard budget ceiling", () => {
    const products = buildSampleCatalog();

    // Selecting Women + floral excludes men's fragrance
    const womenRecs = recommendFragrances(products, {
      intendedFor: "women",
      vibes: ["floral"],
    });
    assert.deepEqual(
      womenRecs.map((r) => r.product.id),
      ["women-floral"]
    );

    // Selecting Men + commanding returns Unisex Oud (eligible for men) and excludes Women items
    const menCommanding = recommendFragrances(products, {
      intendedFor: "men",
      vibes: ["commanding"],
    });
    assert.equal(
      menCommanding.some((r) => r.product.gender === "WOMEN"),
      false
    );
    assert.equal(
      menCommanding.some((r) => r.product.id === "unisex-oud"),
      true
    );

    // Hard budgetMax excludes bottles over budget
    const under300 = recommendFragrances(products, {
      intendedFor: "women",
      vibes: ["sweet"],
      budgetMax: 300,
    });
    assert.deepEqual(
      under300.map((r) => r.product.id),
      ["women-budget-sweet"]
    );

    // Non-matching preferences return [] instead of falling back to every bottle
    const noMatch = recommendFragrances(products, {
      intendedFor: "men",
      fragranceFamily: "Floral",
      budgetMax: 150,
    });
    assert.deepEqual(noMatch, []);
  });

  it("provides closest alternatives without violating opposite-gender exclusion", () => {
    const products = buildSampleCatalog();
    const alts = findClosestFragranceAlternatives(products, {
      intendedFor: "men",
      vibes: ["fresh"],
      budgetMax: 800,
    });
    assert.equal(
      alts.some((a) => a.product.gender === "WOMEN"),
      false
    );
  });

  it("filters catalog cleanly by gender and brand and extracts facets", () => {
    const products = buildSampleCatalog();
    const facets = extractCatalogFacets(products);
    assert.deepEqual(facets.brands, ["Dior", "Maison Avencia", "YSL"]);
    assert.deepEqual(facets.genders, ["MEN", "UNISEX", "WOMEN"]);

    const maisonOnly = filterAndSortStorefrontProducts(products, {
      brand: "Maison Avencia",
      gender: "WOMEN",
    });
    assert.deepEqual(
      maisonOnly.map((p) => p.id),
      ["women-budget-sweet"]
    );
  });
});
