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
import { getOptimizedProductImageUrl } from "@/lib/media/cloudinary-core";
import { formatCurrency } from "@/lib/utils";
import { getDepartmentForCategory } from "@/lib/catalog/product-taxonomy";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getStorefrontProductBySlugOrId(slug);
  if (!product) return { title: "Product Not Found" };

  const baseUrl = getStorefrontBaseUrl();
  const canonicalUrl = `${baseUrl}/shop/${product.slug}`;
  const formattedPrice = formatCurrency(product.sellingPrice, product.currency);
  const ogTitle = `${product.name} — ${formattedPrice}`;
  const detailPrefix = [
    product.brand,
    product.category,
    product.shade,
    product.finish,
    product.size,
  ]
    .filter(Boolean)
    .join(" · ");
  const description = product.description?.trim()
    ? `${detailPrefix ? `${detailPrefix} — ` : ""}${product.description.trim()}`
    : detailPrefix
      ? `${product.name} (${detailPrefix}) available at Avencia Luxury.`
      : `${product.name} available at Avencia Luxury.`;

  const ogImageUrl = product.imageUrl
    ? getOptimizedProductImageUrl(product.imageUrl, "og") ||
      `${baseUrl}/api/storefront/products/${product.slug}/og-image`
    : `${baseUrl}/api/storefront/products/${product.slug}/og-image`;

  const ogImageType = product.imageUrl ? "image/jpeg" : "image/png";

  return {
    title: product.name,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: ogTitle,
      description,
      url: canonicalUrl,
      type: "website",
      siteName: "Avencia Luxury",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${product.name} — ${formattedPrice}`,
          type: ogImageType,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [ogImageUrl],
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

  const productDept = product.department || getDepartmentForCategory(product.category);
  const others = catalog.products.filter((p) => p.id !== product.id);
  const sameCategory = others.filter(
    (p) =>
      product.category &&
      p.category?.toLowerCase() === product.category.toLowerCase()
  );
  const sameDepartment = others.filter(
    (p) =>
      (p.department || getDepartmentForCategory(p.category)) === productDept
  );
  const relatedProducts = Array.from(
    new Map(
      [...sameCategory, ...sameDepartment, ...others].map((item) => [
        item.id,
        item,
      ])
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
