import React from "react";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { ShopCatalogClient } from "@/components/storefront/ShopCatalogClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shop Fragrances",
  description: "Browse available authentic perfumes from Avencia Luxury with live pricing and stock status.",
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; family?: string; search?: string }>;
}) {
  const sp = await searchParams;
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 60 });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Avencia Boutique
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Fragrance Catalogue
        </h1>
        <p className="text-sm text-[#451E2D]/70 max-w-2xl">
          Every perfume shown below reflects live Avencia inventory and current retail pricing.
        </p>
      </div>

      <ShopCatalogClient
        initialProducts={catalog.products}
        facets={catalog.facets}
        initialCategory={sp.category || ""}
        initialFamily={sp.family || ""}
        initialSearch={sp.search || ""}
      />
    </div>
  );
}
