import React from "react";
import type { Metadata } from "next";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { buildGeneralConciergeWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { HeroMonolith } from "@/components/storefront/home/HeroMonolith";
import { KineticMarquee } from "@/components/storefront/motion/KineticMarquee";
import { AsymmetricFeaturedSection } from "@/components/storefront/home/AsymmetricFeaturedSection";
import {
  OlfactoryChaptersShowcase,
  type OlfactoryChapter,
} from "@/components/storefront/home/OlfactoryChaptersShowcase";
import { MostRequestedIndex } from "@/components/storefront/home/MostRequestedIndex";
import { AtelierSplitBanner } from "@/components/storefront/home/AtelierSplitBanner";
import { MarketingCampaignBanner } from "@/components/storefront/home/MarketingCampaignBanner";
import { getCachedPublicMarketingForRequest } from "@/lib/marketing/service";
import {
  getDepartmentForCategory,
  getDepartmentLabel,
  getUnitLabelForCategory,
} from "@/lib/catalog/product-taxonomy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Avencia Luxury — A Scent Worth Remembering",
  description:
    "Curated authentic luxury perfumes, Eau de Parfum, niche Extraits, and Accra boutique delivery by Avencia Luxury Fragrances.",
  alternates: {
    canonical: `${getStorefrontBaseUrl()}/store`,
  },
};

export default async function StoreHomePage() {
  const [catalog, marketing] = await Promise.all([
    getStorefrontCatalog({
      page: 1,
      pageSize: 60,
      sort: "featured",
    }),
    getCachedPublicMarketingForRequest().catch(() => ({
      announcement: null,
      homepageBanner: null,
    })),
  ]);
  const allProducts = catalog.products;

  const featured = allProducts.slice(0, 6);

  const newArrivals = [...allProducts]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);

  const bestSellers = allProducts
    .filter((p) => (p.unitsSold || 0) > 0)
    .sort((a, b) => (b.unitsSold || 0) - (a.unitsSold || 0))
    .slice(0, 5);

  const categoryChapters: OlfactoryChapter[] = catalog.facets.categories.map(
    (cat) => {
      const matching = allProducts.filter(
        (p) => (p.category || "").toLowerCase() === cat.toLowerCase()
      );
      const dept = getDepartmentForCategory(cat);
      return {
        title: cat,
        subtitle: getDepartmentLabel(dept),
        href: `/shop?category=${encodeURIComponent(cat)}`,
        count: matching.length,
        unitSingular: getUnitLabelForCategory(cat, false),
        unitPlural: getUnitLabelForCategory(cat, true),
        previewProduct: matching.find((m) => m.imageUrl) || matching[0] || null,
      };
    }
  );

  const familyChapters: OlfactoryChapter[] = catalog.facets.fragranceFamilies.map(
    (family) => {
      const matching = allProducts.filter(
        (p) => (p.fragranceFamily || "").toLowerCase() === family.toLowerCase()
      );
      return {
        title: family,
        subtitle: "Fragrance Family",
        href: `/shop?family=${encodeURIComponent(family)}`,
        count: matching.length,
        unitSingular: "Bottle",
        unitPlural: "Bottles",
        previewProduct: matching.find((m) => m.imageUrl) || matching[0] || null,
      };
    }
  );

  // Show actual active categories FIRST (Perfumes, Deodorants, Lip Gloss, Lip Liner, etc.)
  const collectionHighlights = [...categoryChapters, ...familyChapters].slice(0, 6);

  const marqueeItems = Array.from(
    new Set([
      ...catalog.facets.categories.map((c) => c.toUpperCase()),
      ...catalog.facets.fragranceFamilies.map((f) => f.toUpperCase()),
      "AUTHENTIC CURATION",
      "LIVE BOUTIQUE STOCK",
      "PERSONAL CONFIRMATION",
      "ACCRA CONCIERGE",
    ])
  );

  const whatsappConcierge = buildGeneralConciergeWhatsAppUrl();
  const introPrepaintScript = `(function(){try{if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||sessionStorage.getItem("avencia_intro_seen_v1")==="1"){document.documentElement.classList.add("sf-intro-seen");}}catch(e){}})();`;

  return (
    <div className="bg-white text-black">
      <script dangerouslySetInnerHTML={{ __html: introPrepaintScript }} />
      {/* 1. Layered Z-Depth Obsidian Cinema Hero */}
      <HeroMonolith tagline={AVENCIA_CONNECT_CONFIG.tagline} />

      {/* 2. Scroll-Velocity Kinetic Marquee */}
      <KineticMarquee items={marqueeItems} />

      {/* 2b. Priority-Selected Marketing Campaign Banner (Strictly Max 1) */}
      {marketing.homepageBanner && (
        <MarketingCampaignBanner banner={marketing.homepageBanner} />
      )}

      {/* 3. Asymmetric Featured Archive */}
      <AsymmetricFeaturedSection
        featured={featured}
        allInStockCount={catalog.allInStockCount}
        whatsappConcierge={whatsappConcierge}
      />

      {/* 4. Dark Pinned Olfactory Chapters */}
      <OlfactoryChaptersShowcase chapters={collectionHighlights} />

      {/* 5. New Arrivals & Most Requested Index */}
      <MostRequestedIndex
        newArrivals={newArrivals}
        bestSellers={bestSellers}
      />

      {/* 6. High-Contrast 50/50 Atelier & Concierge Split */}
      <AtelierSplitBanner whatsappConcierge={whatsappConcierge} />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Store",
            name: "Avencia Luxury Fragrances",
            description:
              "Curated authentic luxury fragrances and boutique concierge delivery in Accra, Ghana.",
            url: `${getStorefrontBaseUrl()}/store`,
            telephone: AVENCIA_CONNECT_CONFIG.phoneLines[0]?.localNumber,
            address: {
              "@type": "PostalAddress",
              addressLocality: "Accra",
              addressCountry: "GH",
            },
            openingHours: "Mo-Su 08:00-19:00",
          }).replace(/</g, "\\u003c"),
        }}
      />
    </div>
  );
}
