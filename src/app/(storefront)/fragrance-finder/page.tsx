import React from "react";
import type { Metadata } from "next";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { FragranceFinderClient } from "@/components/storefront/FragranceFinderClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Fragrance Finder",
  description:
    "Discover real in-stock Avencia perfumes matched to your scent preferences, occasion, and budget.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/fragrance-finder`,
  },
};

export default async function FragranceFinderPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 250 });

  return (
    <div className="bg-white text-black">
      <FragranceFinderClient facets={catalog.facets} />
    </div>
  );
}
