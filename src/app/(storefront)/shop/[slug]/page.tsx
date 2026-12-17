import React from "react";
import { notFound } from "next/navigation";
import {
  getStorefrontCatalog,
  getStorefrontProductBySlugOrId,
} from "@/lib/storefront/catalog";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await getStorefrontProductBySlugOrId(slug);
  if (!product) return { title: "Fragrance Not Found" };
  return {
    title: product.name,
    description:
      product.description ||
      `${product.name} at Avencia Luxury — ${product.size || "Authentic Fragrance"}.`,
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [product, catalog] = await Promise.all([
    getStorefrontProductBySlugOrId(slug),
    getStorefrontCatalog({ page: 1, pageSize: 24, sort: "featured" }),
  ]);

  if (!product) {
    notFound();
  }

  const others = catalog.products.filter((p) => p.id !== product.id);
  const matchedFamilyOrCategory = others.filter(
    (p) =>
      (product.fragranceFamily &&
        p.fragranceFamily?.toLowerCase() === product.fragranceFamily.toLowerCase()) ||
      (product.category &&
        p.category?.toLowerCase() === product.category.toLowerCase())
  );
  const relatedProducts = Array.from(
    new Map(
      [...matchedFamilyOrCategory, ...others].map((item) => [item.id, item])
    ).values()
  ).slice(0, 3);

  return (
    <div className="bg-white text-black">
      <ProductDetailClient
        product={product}
        relatedProducts={relatedProducts}
      />
    </div>
  );
}
