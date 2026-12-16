import React from "react";
import { notFound } from "next/navigation";
import { getStorefrontProductBySlugOrId } from "@/lib/storefront/catalog";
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
  const product = await getStorefrontProductBySlugOrId(slug);
  if (!product) {
    notFound();
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <ProductDetailClient product={product} />
    </div>
  );
}
