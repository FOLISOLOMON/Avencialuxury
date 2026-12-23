import React from "react";
import type { Metadata } from "next";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { ShopCatalogClient } from "@/components/storefront/ShopCatalogClient";
import { SplitHeading } from "@/components/storefront/motion/SplitHeading";
import { DrawHairline } from "@/components/storefront/motion/DrawHairline";
import { AnimatedCounter } from "@/components/storefront/motion/AnimatedCounter";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shop Fragrances & Beauty",
  description:
    "Browse available perfumes, deodorants, lip gloss, lip liners, and luxury beauty essentials from Avencia Luxury with live pricing and stock status.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/shop`,
  },
};

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{
    department?: string;
    category?: string;
    family?: string;
    finish?: string;
    search?: string;
  }>;
}) {
  const sp = await searchParams;
  const catalog = await getStorefrontCatalog({
    page: 1,
    pageSize: 250,
    includeOutOfStock: true,
  });
  const soldOutCount = catalog.products.filter(
    (p) => p.availabilityStatus === "OUT_OF_STOCK" && p.sellingPrice > 0
  ).length;

  return (
    <div className="bg-white text-black">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 pt-10 sm:pt-14 pb-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-500 block">
              Avencia Boutique Archive
            </span>
            <SplitHeading
              text="The Catalogue"
              as="h1"
              immediate
              className="sf-serif text-5xl sm:text-6xl font-normal text-black leading-[0.95]"
            />
            <p className="text-sm text-neutral-600 max-w-xl pt-1">
              Every fragrance, deodorant, lip gloss, and beauty essential below reflects live Avencia inventory and current boutique pricing.
            </p>
          </div>

          <div className="sf-mono text-[11px] uppercase tracking-[0.22em] border border-black px-3.5 py-2 self-start md:self-auto">
            <AnimatedCounter value={catalog.allInStockCount} /> Live{" "}
            {catalog.allInStockCount === 1 ? "Item" : "Items"}
          </div>
        </div>

        <DrawHairline />
      </div>

      <ShopCatalogClient
        initialProducts={catalog.products}
        facets={catalog.facets}
        soldOutCount={soldOutCount}
        initialDepartment={sp.department || ""}
        initialCategory={sp.category || ""}
        initialFamily={sp.family || ""}
        initialFinish={sp.finish || ""}
        initialSearch={sp.search || ""}
      />
    </div>
  );
}
