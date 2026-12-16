import React from "react";
import Link from "next/link";
import { ArrowRight, MessageCircle, Sparkles } from "lucide-react";
import { getStorefrontCatalog } from "@/lib/storefront/catalog";
import { buildGeneralConciergeWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { ProductCard } from "@/components/storefront/ProductCard";

export const dynamic = "force-dynamic";

export default async function StoreHomePage() {
  const catalog = await getStorefrontCatalog({ page: 1, pageSize: 60, sort: "featured" });
  const allProducts = catalog.products;

  const featured = allProducts.slice(0, 6);
  const newArrivals = [...allProducts]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);
  const bestSellers = allProducts
    .filter((p) => (p.unitsSold || 0) > 0)
    .sort((a, b) => (b.unitsSold || 0) - (a.unitsSold || 0))
    .slice(0, 3);

  const collectionHighlights = [
    ...catalog.facets.fragranceFamilies.map((family) => ({
      title: family,
      subtitle: "Fragrance Family",
      href: `/shop?family=${encodeURIComponent(family)}`,
    })),
    ...catalog.facets.categories.map((cat) => ({
      title: cat,
      subtitle: "Curated Category",
      href: `/shop?category=${encodeURIComponent(cat)}`,
    })),
  ].slice(0, 4);

  const whatsappConcierge = buildGeneralConciergeWhatsAppUrl();

  return (
    <div>
      {/* 1. Quiet Luxury Hero */}
      <section className="relative bg-[#451E2D] text-[#F3EBDD] overflow-hidden border-b border-[#F3EBDD]/10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 20% 20%, rgba(243, 235, 221, 0.12) 0%, rgba(69, 30, 45, 0) 55%), radial-gradient(circle at 85% 80%, rgba(22, 8, 13, 0.65) 0%, rgba(69, 30, 45, 0) 60%)",
          }}
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 lg:py-32">
          <div className="max-w-2xl space-y-6">
            <div className="inline-flex items-center gap-2.5 text-[11px] uppercase tracking-[0.28em] text-[#F3EBDD]/75">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo/avencia-mark-light.png"
                alt=""
                aria-hidden="true"
                className="w-3.5 h-auto"
              />
              <span>Avencia Luxury Fragrances</span>
            </div>

            <h1
              className="text-5xl sm:text-6xl lg:text-7xl font-normal tracking-tight leading-[1.03]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {AVENCIA_CONNECT_CONFIG.tagline}
            </h1>

            <p className="text-sm sm:text-base text-[#F3EBDD]/80 leading-relaxed max-w-xl">
              Explore our curated collection of authentic perfumes with transparent pricing and
              live boutique availability. Request your bottle online in moments or consult our
              concierge directly on WhatsApp.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <Link
                href="/shop"
                className="h-12 px-8 rounded-full bg-[#F3EBDD] text-[#451E2D] hover:bg-white text-xs uppercase tracking-[0.2em] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Shop Fragrances</span>
                <ArrowRight className="w-4 h-4" />
              </Link>

              <Link
                href="/fragrance-finder"
                className="h-12 px-7 rounded-full border border-[#F3EBDD]/35 text-[#F3EBDD] hover:bg-[#F3EBDD]/10 text-xs uppercase tracking-[0.18em] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>Fragrance Finder</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Fragrances */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#451E2D]/12 pb-5">
          <div>
            <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
              In-Stock Selection
            </span>
            <h2
              className="text-3xl sm:text-4xl text-[#451E2D] mt-1"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Featured Fragrances
            </h2>
          </div>
          <Link
            href="/shop"
            className="text-xs uppercase tracking-[0.18em] text-[#451E2D] hover:underline inline-flex items-center gap-1.5"
          >
            <span>View Full Catalogue ({catalog.allInStockCount})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {featured.length === 0 ? (
          <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] p-10 text-center space-y-3">
            <p
              className="text-2xl text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              New arrivals are being curated
            </p>
            <p className="text-xs text-[#451E2D]/70">
              Reach out on WhatsApp for personal sourcing and current stock availability.
            </p>
            <a
              href={whatsappConcierge}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em]"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Chat on WhatsApp</span>
            </a>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {featured.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* 3. Curated Collections */}
      {collectionHighlights.length > 0 && (
        <section className="bg-[#EAE0CE]/65 border-y border-[#451E2D]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
                  By Profile &amp; Category
                </span>
                <h2
                  className="text-3xl sm:text-4xl text-[#451E2D] mt-1"
                  style={{ fontFamily: "var(--font-cormorant), serif" }}
                >
                  Curated Collections
                </h2>
              </div>
              <Link
                href="/collections"
                className="text-xs uppercase tracking-[0.18em] text-[#451E2D] hover:underline inline-flex items-center gap-1.5"
              >
                <span>All Collections</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {collectionHighlights.map((col) => (
                <Link
                  key={`${col.subtitle}-${col.title}`}
                  href={col.href}
                  className="group rounded-2xl border border-[#451E2D]/15 bg-[#F3EBDD] p-6 hover:bg-[#451E2D] hover:text-[#F3EBDD] transition-colors space-y-3"
                >
                  <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/55 group-hover:text-[#F3EBDD]/65">
                    {col.subtitle}
                  </span>
                  <div
                    className="text-2xl text-[#451E2D] group-hover:text-[#F3EBDD]"
                    style={{ fontFamily: "var(--font-cormorant), serif" }}
                  >
                    {col.title}
                  </div>
                  <div className="inline-flex items-center gap-1 text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 group-hover:text-[#F3EBDD]">
                    <span>Explore</span>
                    <ArrowRight className="w-3 h-3" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 4. New Arrivals & Real Best Sellers */}
      {newArrivals.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-14">
          <div className="space-y-8">
            <div className="flex items-end justify-between border-b border-[#451E2D]/12 pb-4">
              <div>
                <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
                  Recently Added
                </span>
                <h2
                  className="text-3xl text-[#451E2D]"
                  style={{ fontFamily: "var(--font-cormorant), serif" }}
                >
                  New Arrivals
                </h2>
              </div>
              <Link href="/shop" className="text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:underline">
                Browse All
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {newArrivals.map((p) => (
                <ProductCard key={`new-${p.id}`} product={p} />
              ))}
            </div>
          </div>

          {bestSellers.length > 0 && (
            <div className="space-y-8">
              <div className="flex items-end justify-between border-b border-[#451E2D]/12 pb-4">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
                    Client Favorites
                  </span>
                  <h2
                    className="text-3xl text-[#451E2D]"
                    style={{ fontFamily: "var(--font-cormorant), serif" }}
                  >
                    Most Requested Perfumes
                  </h2>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {bestSellers.map((p) => (
                  <ProductCard key={`best-${p.id}`} product={p} />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 5. Fragrance Finder + Personal Concierge Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-3xl bg-[#451E2D] text-[#F3EBDD] p-8 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <span className="text-[10px] uppercase tracking-[0.24em] text-[#F3EBDD]/65">
                Guided Discovery
              </span>
              <h2
                className="text-3xl sm:text-4xl font-normal"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                Find Your Signature Scent
              </h2>
              <p className="text-sm text-[#F3EBDD]/80 leading-relaxed">
                Select the mood, occasion, and budget you have in mind. Our Fragrance Finder
                matches you transparently against authentic perfumes currently in stock.
              </p>
            </div>
            <div>
              <Link
                href="/fragrance-finder"
                className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#F3EBDD] text-[#451E2D] text-xs uppercase tracking-[0.18em] font-semibold hover:bg-white transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Start Fragrance Finder</span>
              </Link>
            </div>
          </div>

          <div className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-8 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <span className="text-[10px] uppercase tracking-[0.24em] text-[#451E2D]/60">
                The Avencia Standard
              </span>
              <h2
                className="text-3xl sm:text-4xl text-[#451E2D]"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                Thoughtful Curation, Personal Confirmation
              </h2>
              <p className="text-sm text-[#451E2D]/75 leading-relaxed">
                Whether you order directly through our checkout or ask for recommendations on
                WhatsApp, every request is personally reviewed by Avencia to confirm availability
                and arrange seamless delivery.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href={whatsappConcierge}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.18em] hover:bg-[#321420] transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Message on WhatsApp</span>
              </a>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-[#451E2D]/25 text-xs uppercase tracking-[0.18em] text-[#451E2D] hover:bg-[#451E2D]/8 transition-colors"
              >
                <span>Contact Details</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
