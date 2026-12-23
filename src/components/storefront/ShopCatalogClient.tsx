"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { LayoutGrid, Columns2, Search, SlidersHorizontal, X } from "lucide-react";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}
import type {
  PublicStorefrontProduct,
  StorefrontCatalogFacets,
} from "@/lib/storefront/types";
import { filterAndSortStorefrontProducts } from "@/lib/storefront/catalog-core";
import { isBeautyCategory, isFragranceCategory } from "@/lib/catalog/product-taxonomy";
import { ProductCard } from "./ProductCard";
import { StaggerGrid } from "./motion/StaggerGrid";

interface ShopCatalogClientProps {
  initialProducts: PublicStorefrontProduct[];
  facets: StorefrontCatalogFacets;
  soldOutCount?: number;
  initialDepartment?: string;
  initialCategory?: string;
  initialFamily?: string;
  initialFinish?: string;
  initialSearch?: string;
}

export function ShopCatalogClient({
  initialProducts,
  facets,
  soldOutCount = 0,
  initialDepartment = "",
  initialCategory = "",
  initialFamily = "",
  initialFinish = "",
  initialSearch = "",
}: ShopCatalogClientProps) {
  const [search, setSearch] = useState(initialSearch);
  const [department, setDepartment] = useState(initialDepartment);
  const [category, setCategory] = useState(initialCategory);
  const [fragranceFamily, setFragranceFamily] = useState(initialFamily);
  const [finish, setFinish] = useState(initialFinish);
  const [concentration, setConcentration] = useState("");
  const [gender, setGender] = useState("");
  const [brand, setBrand] = useState("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [showSoldOut, setShowSoldOut] = useState(false);
  const [sort, setSort] = useState<
    "featured" | "newest" | "price-asc" | "price-desc" | "best-selling"
  >("featured");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [density, setDensity] = useState<3 | 2>(3);

  const drawerRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const parsedMax = maxPrice.trim() ? Number(maxPrice) : null;
    return filterAndSortStorefrontProducts(initialProducts, {
      search,
      department,
      category,
      finish,
      fragranceFamily,
      concentration,
      gender,
      brand,
      maxPrice: parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null,
      includeOutOfStock: showSoldOut,
      sort,
    });
  }, [
    initialProducts,
    search,
    department,
    category,
    finish,
    fragranceFamily,
    concentration,
    gender,
    brand,
    maxPrice,
    showSoldOut,
    sort,
  ]);

  const activeFilterCount = [
    search,
    department,
    category,
    finish,
    fragranceFamily,
    concentration,
    gender,
    brand,
    maxPrice,
    showSoldOut ? "soldout" : "",
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  const isBeautyView =
    department.toLowerCase() === "beauty" ||
    (Boolean(category) && isBeautyCategory(category));
  const isFragranceOnlyView =
    !isBeautyView &&
    (department.toLowerCase() === "fragrances" ||
      (Boolean(category) && isFragranceCategory(category)));

  const clearAll = () => {
    setSearch("");
    setDepartment("");
    setCategory("");
    setFinish("");
    setFragranceFamily("");
    setConcentration("");
    setGender("");
    setBrand("");
    setMaxPrice("");
    setShowSoldOut(false);
  };

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of initialProducts) {
      if (!showSoldOut && p.availableQuantity <= 0) continue;
      if (p.sellingPrice <= 0) continue;
      if (p.category) {
        map.set(p.category, (map.get(p.category) || 0) + 1);
      }
    }
    return map;
  }, [initialProducts, showSoldOut]);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer || !filtersOpen) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        drawer,
        { y: -8, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.3, ease: "power2.out" }
      );
    }, drawerRef);

    return () => ctx.revert();
  }, [filtersOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [filtered.length, density, filtersOpen, sort]);

  return (
    <div>
      {/* Sticky Monochrome Command Bar */}
      <div className="sticky top-16 sm:top-20 z-30 bg-white/95 backdrop-blur-md border-b border-black/15">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            {/* Search Field */}
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="shop-search-input"
                name="search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by product, brand, shade, note, or category..."
                aria-label="Search products"
                className="w-full h-10 pl-10 pr-4 border border-black/20 bg-white text-xs text-black placeholder:text-neutral-400 focus:outline-none focus:border-black transition-colors"
              />
            </div>

            {/* Right Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`h-10 px-4 border sf-mono text-[10px] uppercase tracking-[0.18em] inline-flex items-center gap-2 transition-colors ${
                  filtersOpen || hasActiveFilters
                    ? "bg-black text-white border-black"
                    : "bg-white text-black border-black/25 hover:border-black"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>
                  Filters{activeFilterCount > 0 ? ` [${activeFilterCount}]` : ""}
                </span>
              </button>

              {soldOutCount > 0 && (
                <button
                  type="button"
                  aria-pressed={showSoldOut}
                  onClick={() => setShowSoldOut((v) => !v)}
                  className={`h-10 px-3.5 border sf-mono text-[10px] uppercase tracking-[0.16em] inline-flex items-center gap-2 transition-colors ${
                    showSoldOut
                      ? "bg-black text-white border-black"
                      : "bg-white text-black border-black/25 hover:border-black"
                  }`}
                >
                  <span>Show Sold-Out Items ({soldOutCount})</span>
                </button>
              )}

              <select
                id="shop-sort-select"
                name="sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as any)}
                aria-label="Sort fragrances"
                className="h-10 px-3.5 border border-black/25 bg-white sf-mono text-[10px] uppercase tracking-[0.16em] text-black focus:outline-none focus:border-black"
              >
                <option value="featured">Sort: Curated</option>
                <option value="newest">Sort: New Arrivals</option>
                <option value="best-selling">Sort: Most Popular</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
              </select>

              {/* Desktop Grid Density Toggle */}
              <div
                className="hidden lg:inline-flex border border-black/25"
                role="group"
                aria-label="Grid density"
              >
                <button
                  type="button"
                  onClick={() => setDensity(3)}
                  aria-label="3 column grid"
                  className={`h-10 w-10 inline-flex items-center justify-center transition-colors ${
                    density === 3
                      ? "bg-black text-white"
                      : "bg-white text-black hover:bg-[#F4F4F4]"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDensity(2)}
                  aria-label="2 column editorial grid"
                  className={`h-10 w-10 border-l border-black/25 inline-flex items-center justify-center transition-colors ${
                    density === 2
                      ? "bg-black text-white"
                      : "bg-white text-black hover:bg-[#F4F4F4]"
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Primary Category Strip (always visible) */}
          {facets.categories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setCategory("");
                  setDepartment("");
                  setFinish("");
                }}
                className={`shrink-0 px-3 py-1.5 border sf-mono text-[10px] uppercase tracking-[0.18em] transition-colors ${
                  !category && !department
                    ? "bg-black text-white border-black"
                    : "bg-white text-neutral-600 border-black/15 hover:border-black hover:text-black"
                }`}
              >
                All
              </button>
              {facets.categories.map((cat) => {
                const active = category.toLowerCase() === cat.toLowerCase();
                const count = categoryCounts.get(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      if (active) {
                        setCategory("");
                      } else {
                        setCategory(cat);
                        setDepartment("");
                        if (isBeautyCategory(cat)) {
                          setFragranceFamily("");
                          setConcentration("");
                          setGender("");
                        } else {
                          setFinish("");
                        }
                      }
                    }}
                    className={`shrink-0 px-3 py-1.5 border sf-mono text-[10px] uppercase tracking-[0.18em] transition-colors ${
                      active
                        ? "bg-black text-white border-black"
                        : "bg-white text-neutral-600 border-black/15 hover:border-black hover:text-black"
                    }`}
                  >
                    {cat}
                    {typeof count === "number" ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>
          )}

          {/* Contextual Secondary Chip Strip: Fragrance Families (only for All or Fragrances) */}
          {!isBeautyView && facets.fragranceFamilies.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setFragranceFamily("")}
                className={`shrink-0 px-2.5 py-1 border sf-mono text-[9px] uppercase tracking-[0.18em] transition-colors ${
                  !fragranceFamily
                    ? "bg-neutral-900 text-white border-neutral-900"
                    : "bg-[#F4F4F4] text-neutral-600 border-black/10 hover:border-black hover:text-black"
                }`}
              >
                All Families
              </button>
              {facets.fragranceFamilies.map((family) => {
                const active =
                  fragranceFamily.toLowerCase() === family.toLowerCase();
                return (
                  <button
                    key={family}
                    type="button"
                    onClick={() => setFragranceFamily(active ? "" : family)}
                    className={`shrink-0 px-2.5 py-1 border sf-mono text-[9px] uppercase tracking-[0.18em] transition-colors ${
                      active
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-[#F4F4F4] text-neutral-600 border-black/10 hover:border-black hover:text-black"
                    }`}
                  >
                    {family}
                  </button>
                );
              })}
            </div>
          )}

          {/* Contextual Secondary Chip Strip: Finishes (for Beauty views) */}
          {isBeautyView && facets.finishes.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setFinish("")}
                className={`shrink-0 px-2.5 py-1 border sf-mono text-[9px] uppercase tracking-[0.18em] transition-colors ${
                  !finish
                    ? "bg-neutral-900 text-white border-neutral-900"
                    : "bg-[#F4F4F4] text-neutral-600 border-black/10 hover:border-black hover:text-black"
                }`}
              >
                All Finishes
              </button>
              {facets.finishes.map((fin) => {
                const active = finish.toLowerCase() === fin.toLowerCase();
                return (
                  <button
                    key={fin}
                    type="button"
                    onClick={() => setFinish(active ? "" : fin)}
                    className={`shrink-0 px-2.5 py-1 border sf-mono text-[9px] uppercase tracking-[0.18em] transition-colors ${
                      active
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-[#F4F4F4] text-neutral-600 border-black/10 hover:border-black hover:text-black"
                    }`}
                  >
                    {fin}
                  </button>
                );
              })}
            </div>
          )}

          {/* Collapsible Filter Drawer */}
          {(filtersOpen || hasActiveFilters) && (
            <div
              ref={drawerRef}
              className="pt-3 border-t border-black/10 space-y-3"
            >
              {filtersOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pb-1">
                  {!isBeautyView && (
                    <div>
                      <label
                        htmlFor="shop-filter-gender"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        For Whom
                      </label>
                      <select
                        id="shop-filter-gender"
                        name="gender"
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
                      >
                        <option value="">All Genders</option>
                        <option value="MEN">For Men</option>
                        <option value="WOMEN">For Women</option>
                        <option value="UNISEX">Unisex</option>
                      </select>
                    </div>
                  )}

                  {facets.brands.length > 0 && (
                    <div>
                      <label
                        htmlFor="shop-filter-brand"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        Brand / House
                      </label>
                      <select
                        id="shop-filter-brand"
                        name="brand"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
                      >
                        <option value="">All Brands</option>
                        {facets.brands.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {facets.categories.length > 0 && (
                    <div>
                      <label
                        htmlFor="shop-filter-category"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        Category
                      </label>
                      <select
                        id="shop-filter-category"
                        name="category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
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

                  {!isFragranceOnlyView && facets.finishes.length > 0 && (
                    <div>
                      <label
                        htmlFor="shop-filter-finish"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        Finish
                      </label>
                      <select
                        id="shop-filter-finish"
                        name="finish"
                        value={finish}
                        onChange={(e) => setFinish(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
                      >
                        <option value="">Any Finish</option>
                        {facets.finishes.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!isBeautyView && facets.fragranceFamilies.length > 0 && (
                    <div>
                      <label
                        htmlFor="shop-filter-family"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        Fragrance Family
                      </label>
                      <select
                        id="shop-filter-family"
                        name="fragranceFamily"
                        value={fragranceFamily}
                        onChange={(e) => setFragranceFamily(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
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

                  {!isBeautyView && facets.concentrations.length > 0 && (
                    <div>
                      <label
                        htmlFor="shop-filter-concentration"
                        className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                      >
                        Concentration
                      </label>
                      <select
                        id="shop-filter-concentration"
                        name="concentration"
                        value={concentration}
                        onChange={(e) => setConcentration(e.target.value)}
                        className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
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
                    <label
                      htmlFor="shop-filter-max-price"
                      className="block sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mb-1"
                    >
                      Max Budget (GH₵)
                    </label>
                    <input
                      id="shop-filter-max-price"
                      name="maxPrice"
                      type="number"
                      min={0}
                      step="10"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                      placeholder={
                        facets.maxPrice > 0 ? `Up to ${facets.maxPrice}` : "Any price"
                      }
                      className="w-full h-10 px-3 border border-black/20 bg-white text-xs text-black focus:border-black focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500">
                <span>
                  Showing <strong className="text-black">{filtered.length}</strong>{" "}
                  available {filtered.length === 1 ? "item" : "items"}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAll}
                    className="inline-flex items-center gap-1 text-black hover:underline"
                  >
                    <X className="w-3 h-3" />
                    <span>Clear All Filters</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Catalogue Grid */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        {!hasActiveFilters && !filtersOpen && (
          <div className="mb-8 sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500">
            Showing {filtered.length} curated items
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="border border-black/20 bg-[#F4F4F4] px-6 py-20 text-center space-y-5">
            <h3 className="sf-serif text-3xl sm:text-4xl text-black">
              No matching products found
            </h3>
            <p className="text-sm text-neutral-600 max-w-md mx-auto">
              Adjust your search keywords or reset active filters to display all
              currently available items.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAll}
                className="px-7 py-3 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] hover:bg-neutral-800 transition-colors"
              >
                Reset Catalogue
              </button>
            )}
          </div>
        ) : (
          <StaggerGrid
            key={`${density}-${filtered.length}-${sort}`}
            className={`grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-12 ${
              density === 2 ? "lg:grid-cols-2" : "lg:grid-cols-3"
            }`}
          >
            {filtered.map((product, idx) => (
              <ProductCard
                key={product.id}
                product={product}
                indexLabel={`NO. ${String(idx + 1).padStart(2, "0")}`}
              />
            ))}
          </StaggerGrid>
        )}
      </div>
    </div>
  );
}
