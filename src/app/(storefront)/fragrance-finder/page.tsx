import React from "react";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { FragranceFinderClient } from "@/components/storefront/FragranceFinderClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Fragrance Finder",
  description: "Discover real in-stock Avencia perfumes matched to your scent preferences, occasion, and budget.",
};

export default async function FragranceFinderPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 60 });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Personal Discovery
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Fragrance Finder
        </h1>
        <p className="text-sm text-[#451E2D]/70 max-w-2xl">
          Share the mood and occasion you are looking for. We match your preferences against real
          in-stock Avencia fragrances using recorded scent metadata.
        </p>
      </div>

      <FragranceFinderClient facets={catalog.facets} />
    </div>
  );
}
