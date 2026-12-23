import React from "react";
import type { Metadata } from "next";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import {
  getDepartmentForCategory,
  getDepartmentLabel,
  getUnitLabelForCategory,
} from "@/lib/catalog/product-taxonomy";
import {
  CollectionsLookbookClient,
  type CollectionGroup,
} from "@/components/storefront/CollectionsLookbookClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections",
  description:
    "Explore Avencia Luxury fragrances, deodorants, lip gloss, lip liner, and beauty essentials grouped cleanly by department and category.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/collections`,
  },
};

export default async function CollectionsPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 250 });

  const groupsMap = new Map<
    string,
    {
      title: string;
      subtitle: string;
      unitSingular: string;
      unitPlural: string;
      filterHref: string;
      items: typeof catalog.products;
    }
  >();

  for (const product of catalog.products) {
    const dept = product.department || getDepartmentForCategory(product.category);
    const cat = product.category?.trim() || "";
    const groupByCategory =
      dept !== "FRAGRANCES" || cat.toLowerCase() === "deodorants" || !product.fragranceFamily?.trim();

    const groupKey = groupByCategory
      ? `cat:${cat || "Signature Selection"}`
      : `fam:${product.fragranceFamily!.trim()}`;

    const existing = groupsMap.get(groupKey);
    if (existing) {
      existing.items.push(product);
      continue;
    }

    if (groupByCategory) {
      const title = cat || "Signature Selection";
      groupsMap.set(groupKey, {
        title,
        subtitle: cat ? getDepartmentLabel(dept) : "Curated Edit",
        unitSingular: getUnitLabelForCategory(cat, false),
        unitPlural: getUnitLabelForCategory(cat, true),
        filterHref: cat ? `/shop?category=${encodeURIComponent(cat)}` : "/shop",
        items: [product],
      });
    } else {
      const fam = product.fragranceFamily!.trim();
      groupsMap.set(groupKey, {
        title: fam,
        subtitle: "Fragrance Family",
        unitSingular: "Fragrance",
        unitPlural: "Fragrances",
        filterHref: `/shop?family=${encodeURIComponent(fam)}`,
        items: [product],
      });
    }
  }

  const orderedGroups: CollectionGroup[] = Array.from(groupsMap.values()).sort(
    (a, b) => a.title.localeCompare(b.title)
  );

  return <CollectionsLookbookClient groups={orderedGroups} />;
}
