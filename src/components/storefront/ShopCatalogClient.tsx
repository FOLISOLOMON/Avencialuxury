"use client";

import React, { useMemo, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type {
  PublicStorefrontProduct,
  StorefrontCatalogFacets,
} from "@/lib/storefront/types";
import { filterAndSortStorefrontProducts } from "@/lib/storefront/catalog-core";
import { ProductCard } from "./ProductCard";

interface ShopCatalogClientProps {
  initialProducts: PublicStorefrontProduct[];
  facets: StorefrontCatalogFacets;
  initialCategory?: string;
  initialFamily?: string;
  initialSearch?: string;
}

export function ShopCatalogClient({
  initialProducts,
  facets,
  initialCategory = "",
  initialFamily = "",
  initialSearch = "",
}: ShopCatalogClientProps) {
  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState(initialCategory);
  const [fragranceFamily, setFragranceFamily] = useState(initialFamily);
  const [concentration, setConcentration] = useState("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [sort, setSort] = useState<
    "featured" | "newest" | "price-asc" | "price-desc" | "best-selling"
  >("featured");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filtered = useMemo(() => {
    const parsedMax = maxPrice.trim() ? Number(maxPrice) : null;
    return filterAndSortStorefrontProducts(initialProducts, {
      search,
      category,
      fragranceFamily,
      concentration,
      maxPrice: parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null,
      sort,
    });
  }, [initialProducts, search, category, fragranceFamily, concentration, maxPrice, sort]);

  const hasActiveFilters = Boolean(
    search || category || fragranceFamily || concentration || maxPrice
  );

  const clearAll = () => {
    setSearch("");
    setCategory("");
    setFragranceFamily("");
    setConcentration("");
    setMaxPrice("");
  };

  return (
    <div className="space-y-8">
      {/* Search + Sort + Filter Bar */}
      <div className="rounded-2xl border border-[#451E2D]/12 bg-[#FAF6EE] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#451E2D]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by perfume, brand, note, or occasion..."
              aria-label="Search perfumes"
              className="w-full h-11 pl-10 pr-4 rounded-full border border-[#451E2D]/20 bg-[#F3EBDD] text-sm text-[#2A111B] placeholder:text-[#451E2D]/45 focus:outline-none focus:border-[#451E2D]"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="h-11 px-4 rounded-full border border-[#451E2D]/25 bg-[#F3EBDD] text-xs uppercase tracking-[0.15em] text-[#451E2D] inline-flex items-center gap-2 hover:bg-[#451E2D]/8 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as any)}
              aria-label="Sort fragrances"
              className="h-11 px-4 rounded-full border border-[#451E2D]/25 bg-[#F3EBDD] text-xs uppercase tracking-[0.12em] text-[#451E2D] focus:outline-none focus:border-[#451E2D]"
            >
              <option value="featured">Curated</option>
              <option value="newest">New Arrivals</option>
              <option value="best-selling">Most Popular</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        {(filtersOpen || hasActiveFilters) && (
          <div className="pt-3 border-t border-[#451E2D]/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {facets.categories.length > 0 && (
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
                >
                  <option value="">All Categories</option>
                  {facets.categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {facets.fragranceFamilies.length > 0 && (
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1">
                  Fragrance Family
                </label>
                <select
                  value={fragranceFamily}
                  onChange={(e) => setFragranceFamily(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
                >
                  <option value="">All Families</option>
                  {facets.fragranceFamilies.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {facets.concentrations.length > 0 && (
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1">
                  Concentration
                </label>
                <select
                  value={concentration}
                  onChange={(e) => setConcentration(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
                >
                  <option value="">Any Concentration</option>
                  {facets.concentrations.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1">
                Max Budget (GH₵)
              </label>
              <input
                type="number"
                min={0}
                step="10"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder={facets.maxPrice > 0 ? `Up to ${facets.maxPrice}` : "Any price"}
                className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-[#451E2D]/70">
          <span>
            Showing <strong className="text-[#451E2D]">{filtered.length}</strong> available{" "}
            {filtered.length === 1 ? "fragrance" : "fragrances"}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 text-[11px] uppercase tracking-[0.14em] text-[#451E2D] hover:underline"
            >
              <X className="w-3 h-3" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] px-6 py-16 text-center space-y-4">
          <h3
            className="text-3xl text-[#451E2D]"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            No matching fragrances found
          </h3>
          <p className="text-sm text-[#451E2D]/70 max-w-md mx-auto">
            Try adjusting your search terms or clearing active filters to view all currently
            available bottles.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="px-6 py-2.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em] hover:bg-[#341521]"
            >
              Reset Catalogue
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
