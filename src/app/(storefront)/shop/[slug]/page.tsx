import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getStorefrontCatalog,
  getStorefrontProductBySlugOrId,
} from "@/lib/storefront/catalog";
import { getApprovedProductReviews } from "@/lib/services/verified-reviews";
import { buildProductReviewJsonLd } from "@/lib/services/verified-reviews-core";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getStorefrontProductBySlugOrId(slug);
  if (!product) return { title: "Fragrance Not Found" };

  const baseUrl = getStorefrontBaseUrl();
  const canonicalUrl = `${baseUrl}/shop/${product.slug}`;
  const description =
    product.description ||
    `${product.name} at Avencia Luxury — ${product.size || "Authentic Fragrance"}.`;

  return {
    title: product.name,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${product.name} | Avencia Luxury`,
      description,
      url: canonicalUrl,
      type: "website",
      ...(product.imageUrl
        ? { images: [{ url: product.imageUrl, alt: product.name }] }
        : {}),
    },
    twitter: {
      card: product.imageUrl ? "summary_large_image" : "summary",
      title: `${product.name} | Avencia Luxury`,
      description,
      ...(product.imageUrl ? { images: [product.imageUrl] } : {}),
    },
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

  const reviewsData = await getApprovedProductReviews(product.id);
  const reviewJsonLd = buildProductReviewJsonLd(
    reviewsData.reviews,
    reviewsData.summary
  );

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

  const baseUrl = getStorefrontBaseUrl();
  const canonicalUrl = `${baseUrl}/shop/${product.slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        name: product.name,
        description:
          product.description ||
          `${product.name} by ${product.brand || "Avencia Luxury"}`,
        ...(product.imageUrl ? { image: [product.imageUrl] } : {}),
        ...(product.brand
          ? { brand: { "@type": "Brand", name: product.brand } }
          : {}),
        ...(product.category ? { category: product.category } : {}),
        ...(reviewJsonLd ? reviewJsonLd : {}),
        offers: {
          "@type": "Offer",
          url: canonicalUrl,
          priceCurrency: product.currency || "GHS",
          price: product.sellingPrice.toFixed(2),
          availability:
            product.availabilityStatus === "OUT_OF_STOCK"
              ? "https://schema.org/OutOfStock"
              : "https://schema.org/InStock",
          seller: {
            "@type": "Organization",
            name: "Avencia Luxury Fragrances",
          },
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Store",
            item: `${baseUrl}/store`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Shop",
            item: `${baseUrl}/shop`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: product.name,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  return (
    <div className="bg-white text-black">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <ProductDetailClient
        product={product}
        relatedProducts={relatedProducts}
        reviewsData={reviewsData}
      />
    </div>
  );
}
