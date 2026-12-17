import React from "react";
import type { Metadata } from "next";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import {
  CollectionsLookbookClient,
  type CollectionGroup,
} from "@/components/storefront/CollectionsLookbookClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections",
  description:
    "Explore Avencia Luxury fragrances grouped by category and fragrance family.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/collections`,
  },
};

export default async function CollectionsPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 250 });

  const groupsMap = new Map<string, typeof catalog.products>();
  for (const product of catalog.products) {
    const groupKey =
      product.fragranceFamily?.trim() ||
      product.category?.trim() ||
      "Signature Selection";
    const list = groupsMap.get(groupKey) || [];
    list.push(product);
    groupsMap.set(groupKey, list);
  }

  const orderedGroups: CollectionGroup[] = Array.from(groupsMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([title, items]) => ({ title, items }));

  return <CollectionsLookbookClient groups={orderedGroups} />;
}
