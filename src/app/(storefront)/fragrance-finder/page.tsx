import React from "react";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { FragranceFinderClient } from "@/components/storefront/FragranceFinderClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Fragrance Finder",
  description:
    "Discover real in-stock Avencia perfumes matched to your scent preferences, occasion, and budget.",
};

export default async function FragranceFinderPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 60 });

  return (
    <div className="bg-white text-black">
      <FragranceFinderClient facets={catalog.facets} />
    </div>
  );
}
