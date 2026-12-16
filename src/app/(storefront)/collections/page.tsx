import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { ProductCard } from "@/components/storefront/ProductCard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Collections",
  description: "Explore Avencia Luxury fragrances grouped by category and fragrance family.",
};

export default async function CollectionsPage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 60 });

  // Group available products by fragranceFamily or category
  const groups = new Map<string, typeof catalog.products>();
  for (const product of catalog.products) {
    const groupKey =
      product.fragranceFamily?.trim() ||
      product.category?.trim() ||
      "Signature Selection";
    const list = groups.get(groupKey) || [];
    list.push(product);
    groups.set(groupKey, list);
  }

  const orderedGroups = Array.from(groups.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-14">
      <div className="space-y-2 border-b border-[#451E2D]/12 pb-6">
        <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
          Curated Edit
        </span>
        <h1
          className="text-4xl sm:text-5xl text-[#451E2D]"
          style={{ fontFamily: "var(--font-cormorant), serif" }}
        >
          Fragrance Collections
        </h1>
        <p className="text-sm text-[#451E2D]/70 max-w-2xl">
          Organized dynamically from Avencia&apos;s genuine active catalogue by fragrance family and
          category.
        </p>
      </div>

      {orderedGroups.length === 0 ? (
        <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] p-12 text-center space-y-3">
          <p
            className="text-2xl text-[#451E2D]"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            Collections are currently being refreshed
          </p>
          <Link
            href="/shop"
            className="inline-block px-6 py-2.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em]"
          >
            Visit Shop
          </Link>
        </div>
      ) : (
        orderedGroups.map(([title, items]) => (
          <section key={title} className="space-y-6">
            <div className="flex items-end justify-between border-b border-[#451E2D]/12 pb-3">
              <div>
                <h2
                  className="text-3xl text-[#451E2D]"
                  style={{ fontFamily: "var(--font-cormorant), serif" }}
                >
                  {title}
                </h2>
                <p className="text-xs text-[#451E2D]/60">
                  {items.length} available {items.length === 1 ? "fragrance" : "fragrances"}
                </p>
              </div>
              <Link
                href={`/shop?search=${encodeURIComponent(title === "Signature Selection" ? "" : title)}`}
                className="text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:underline inline-flex items-center gap-1"
              >
                <span>Filter in Shop</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {items.slice(0, 6).map((p) => (
                <ProductCard key={`${title}-${p.id}`} product={p} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
