"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import type { PublicStorefrontProduct } from "@/lib/storefront/types";
import type {
  ApprovedProductReviewSummary,
  ApprovedPublicReviewDTO,
} from "@/lib/services/verified-reviews-core";
import { formatGenderLabel } from "@/lib/storefront/fragrance-taxonomy";
import { getDepartmentForCategory } from "@/lib/catalog/product-taxonomy";
import { formatCurrency } from "@/lib/utils";
import { buildProductWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { ProductImage } from "./ProductImage";
import { ProductCard } from "./ProductCard";
import { NotifyMeWaitlistCard } from "./NotifyMeWaitlistCard";
import { ProductReviewsSection } from "./ProductReviewsSection";
import { useStorefrontCart } from "./StorefrontCartProvider";
import { StaggerGrid } from "./motion/StaggerGrid";
import { SplitHeading } from "./motion/SplitHeading";
import { DrawHairline } from "./motion/DrawHairline";

export function ProductDetailClient({
  product,
  relatedProducts = [],
  reviewsData,
}: {
  product: PublicStorefrontProduct;
  relatedProducts?: PublicStorefrontProduct[];
  reviewsData?: {
    reviews: ApprovedPublicReviewDTO[];
    summary: ApprovedProductReviewSummary;
  };
}) {
  const { addItem } = useStorefrontCart();
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [showMobileBar, setShowMobileBar] = useState(false);

  const imageFrameRef = useRef<HTMLDivElement | null>(null);
  const imageTiltRef = useRef<HTMLDivElement | null>(null);
  const dossierRef = useRef<HTMLDivElement | null>(null);
  const notesWrapRef = useRef<HTMLDivElement | null>(null);
  const primaryAddRef = useRef<HTMLButtonElement | null>(null);
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const isOut = product.availableQuantity <= 0;
  const maxQty = Math.max(1, product.availableQuantity);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (imageFrameRef.current) {
        gsap.fromTo(
          imageFrameRef.current,
          { clipPath: "inset(100% 0% 0% 0%)", opacity: 0.4 },
          {
            clipPath: "inset(0% 0% 0% 0%)",
            opacity: 1,
            duration: 1.0,
            ease: "power4.out",
            clearProps: "clipPath",
          }
        );
      }
      if (dossierRef.current) {
        gsap.fromTo(
          dossierRef.current.children,
          { y: 18, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.75,
            stagger: 0.06,
            ease: "power3.out",
            clearProps: "transform",
          }
        );
      }
      if (notesWrapRef.current) {
        gsap.fromTo(
          notesWrapRef.current.children,
          { y: 12, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.55,
            stagger: 0.04,
            delay: 0.25,
            ease: "power3.out",
            clearProps: "transform",
          }
        );
      }
    });

    return () => ctx.revert();
  }, [product.id]);

  // Subtle pointer-follow micro-zoom / tilt on gallery plate (desktop)
  useEffect(() => {
    const frame = imageFrameRef.current;
    const tilt = imageTiltRef.current;
    if (!frame || !tilt) return;

    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isDesktop || isReduced) return;

    const rotXTo = gsap.quickTo(tilt, "rotationX", { duration: 0.55, ease: "power3.out" });
    const rotYTo = gsap.quickTo(tilt, "rotationY", { duration: 0.55, ease: "power3.out" });
    const scaleTo = gsap.quickTo(tilt, "scale", { duration: 0.55, ease: "power3.out" });
    gsap.set(tilt, { transformPerspective: 1000 });

    const onMove = (e: MouseEvent) => {
      const rect = frame.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      rotYTo(nx * 6);
      rotXTo(-ny * 5);
      scaleTo(1.03);
    };

    const onLeave = () => {
      rotXTo(0);
      rotYTo(0);
      scaleTo(1);
    };

    frame.addEventListener("mousemove", onMove, { passive: true });
    frame.addEventListener("mouseleave", onLeave);
    return () => {
      frame.removeEventListener("mousemove", onMove);
      frame.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  // Show sticky mobile bar when primary Add-to-Bag button scrolls out of view
  useEffect(() => {
    const target = primaryAddRef.current;
    if (!target || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setShowMobileBar(!entry.isIntersecting && entry.boundingClientRect.top < 0);
        }
      },
      { threshold: 0 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const handleAdd = () => {
    if (isOut) return;
    addItem(product, quantity);
    setAddedFeedback(true);
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (primaryAddRef.current && !prefersReduced) {
      gsap.fromTo(
        primaryAddRef.current,
        { scale: 0.96 },
        { scale: 1, duration: 0.45, ease: "elastic.out(1, 0.5)", clearProps: "transform" }
      );
    }
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    addedTimerRef.current = window.setTimeout(() => {
      setAddedFeedback(false);
      addedTimerRef.current = null;
    }, 2000);
  };

  const department = product.department || getDepartmentForCategory(product.category);
  const isBeauty = department === "BEAUTY";
  const isFragrance = department === "FRAGRANCES";
  const genderLabel = isFragrance ? formatGenderLabel(product.gender) : null;
  const specItems = (
    isBeauty
      ? [
          product.category ? { label: "Category", value: product.category } : null,
          product.shade ? { label: "Shade", value: product.shade } : null,
          product.finish ? { label: "Finish", value: product.finish } : null,
          product.size ? { label: "Size / Weight", value: product.size } : null,
        ]
      : isFragrance
        ? [
            product.size ? { label: "Volume", value: product.size } : null,
            product.concentration ? { label: "Strength", value: product.concentration } : null,
            product.fragranceFamily ? { label: "Family", value: product.fragranceFamily } : null,
            genderLabel ? { label: "For Whom", value: genderLabel } : null,
            product.longevity ? { label: "Longevity", value: product.longevity } : null,
            product.sillage ? { label: "Projection", value: product.sillage } : null,
          ]
        : [
            product.category ? { label: "Category", value: product.category } : null,
            product.size ? { label: "Size / Pack", value: product.size } : null,
          ]
  ).filter((item): item is { label: string; value: string } => Boolean(item));

  const whatsappUrl = buildProductWhatsAppUrl({
    name: product.name,
    size: product.size,
    concentration: product.concentration,
    sellingPrice: product.sellingPrice,
    currency: product.currency,
    intent: isOut ? "availability" : "enquiry",
  });

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-16 pb-24 lg:pb-16">
      {/* Architectural Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-2.5 sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 border-b border-black/12 pb-4"
      >
        <Link
          href="/shop"
          className="inline-flex items-center gap-1.5 text-black hover:opacity-65 transition-opacity"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Catalogue</span>
        </Link>
        <span>/</span>
        {isFragrance && product.fragranceFamily ? (
          <>
            <Link
              href={`/shop?family=${encodeURIComponent(product.fragranceFamily)}`}
              className="hover:text-black transition-colors"
            >
              {product.fragranceFamily}
            </Link>
            <span>/</span>
          </>
        ) : product.category ? (
          <>
            <Link
              href={`/shop?category=${encodeURIComponent(product.category)}`}
              className="hover:text-black transition-colors"
            >
              {product.category}
            </Link>
            <span>/</span>
          </>
        ) : null}
        <span className="text-black truncate">{product.name}</span>
      </nav>

      {/* Main 12-Column Gallery & Scent Dossier */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Left: Sticky Gallery Monolith */}
        <div className="lg:col-span-7 lg:sticky lg:top-[calc(var(--sf-header-height,80px)+1.5rem)] space-y-3">
          <div
            ref={imageFrameRef}
            data-cursor="INSPECT"
            className="relative overflow-hidden sf-card-sheen"
          >
            <div ref={imageTiltRef} className="will-change-transform">
              <ProductImage
                src={product.imageUrl}
                alt={product.name}
                sizeLabel={product.size}
                fallbackLabel={product.category}
                aspectClassName="aspect-[4/4.5]"
                variant="detail"
                priority
              />
            </div>

            <div className="pointer-events-none absolute top-4 left-4 bg-black text-white px-3 py-1 sf-mono text-[10px] uppercase tracking-[0.2em]">
              {isBeauty
                ? [product.shade, product.finish, product.size].filter(Boolean).join(" · ") ||
                  product.category ||
                  "Avencia Beauty"
                : [product.size, product.concentration].filter(Boolean).join(" · ") ||
                  product.category ||
                  "Original Flacon"}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border border-black/12 bg-[#F4F4F4] px-4 py-3 sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-600">
            <span className="inline-flex items-center gap-2 text-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Authenticity Verified</span>
            </span>
            <span>Personal Boutique Confirmation</span>
          </div>
        </div>

        {/* Right: Scent Dossier & Acquisition Console */}
        <div ref={dossierRef} className="lg:col-span-5 space-y-7">
          <div className="space-y-4">
            {(product.brand || product.category) && (
              <p className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
                {[product.brand, product.category].filter(Boolean).join(" · ")}
              </p>
            )}

            <SplitHeading
              text={product.name}
              as="h1"
              immediate
              className="sf-serif text-4xl sm:text-5xl lg:text-[3.4rem] font-normal text-black leading-[1.02]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="sf-mono text-2xl font-medium text-black">
                {formatCurrency(product.sellingPrice, product.currency)}
              </span>

              {product.availabilityStatus !== "IN_STOCK" && (
                <span
                  className={`inline-flex items-center px-3 py-1 border sf-mono text-[10px] uppercase tracking-[0.18em] ${
                    product.availabilityStatus === "LOW_STOCK"
                      ? "border-black bg-[#F4F4F4] text-black"
                      : "border-black/25 bg-white text-neutral-500"
                  }`}
                >
                  {product.availabilityStatus === "LOW_STOCK"
                    ? `Limited · ${product.availableQuantity} Left`
                    : "Currently Out of Stock"}
                </span>
              )}
            </div>

            <DrawHairline />
          </div>

          {/* Hairline Spec Matrix */}
          {specItems.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 border-t border-l border-black/15 bg-white">
              {specItems.map((item) => (
                <div
                  key={item.label}
                  className="p-3.5 border-r border-b border-black/15"
                >
                  <div className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600">
                    {item.label}
                  </div>
                  <div className="sf-mono text-xs font-medium text-black mt-1">
                    {item.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Acquisition Console */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="inline-flex items-center justify-between sm:justify-start border border-black/30 bg-white h-14">
                <button
                  type="button"
                  disabled={isOut || quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="h-full px-4 text-black hover:bg-[#F4F4F4] disabled:opacity-35 transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-5 sf-mono text-sm font-medium text-black">
                  {quantity}
                </span>
                <button
                  type="button"
                  disabled={isOut || quantity >= maxQty}
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  aria-label="Increase quantity"
                  className="h-full px-4 text-black hover:bg-[#F4F4F4] disabled:opacity-35 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                ref={primaryAddRef}
                type="button"
                disabled={isOut}
                data-cursor="ADD"
                onClick={handleAdd}
                className="sf-btn-ink sf-btn-ink-neutral w-full sm:w-auto sm:flex-1 h-14 min-h-[56px] px-6 py-3.5 bg-black text-white hover:bg-neutral-800 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed sf-mono text-xs uppercase tracking-[0.2em] font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors will-change-transform"
              >
                {addedFeedback ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Added to Selection</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>
                      {isOut ? "Currently Unavailable" : "Add to Bag"}
                    </span>
                  </>
                )}
              </button>
            </div>

              {isOut && (
                <NotifyMeWaitlistCard
                  productId={product.id}
                  productName={product.name}
                />
              )}

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-cursor="EXPLORE"
              className="sf-btn-ink sf-btn-ink-dark w-full min-h-[52px] py-3.5 px-6 border border-black text-black sf-mono text-[11px] uppercase tracking-[0.18em] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>
                {isOut
                  ? "Request Restock Alert on WhatsApp"
                  : isFragrance
                    ? "Enquire About This Scent on WhatsApp"
                    : "Enquire About This Item on WhatsApp"}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="bg-[#F4F4F4] border-l-2 border-black p-4 text-xs text-neutral-700 leading-relaxed">
            Submit your selection as an order request without creating an account.
            Avencia verifies physical stock, confirms delivery timing, and shares
            payment instructions personally.
          </div>

          {/* Recorded Notes / Key Ingredients */}
          {product.fragranceNotes.length > 0 && (
            <div className="space-y-3 border-t border-black/15 pt-6">
              <h2 className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
                {isBeauty ? "Key Notes & Ingredients" : "Recorded Fragrance Notes"}
              </h2>
              <div ref={notesWrapRef} className="flex flex-wrap gap-2">
                {product.fragranceNotes.map((note, idx) => (
                  <span
                    key={note}
                    className="inline-flex items-center gap-2 px-3 py-1.5 border border-black/20 bg-white sf-mono text-[11px] text-black"
                  >
                    <span className="text-[10px] text-neutral-600">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span>{note}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Editorial Description */}
          {product.description && (
            <div className="space-y-2 border-t border-black/15 pt-6">
              <h2 className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
                {isFragrance ? "About This Fragrance" : "About This Product"}
              </h2>
              <p className="text-sm leading-relaxed text-neutral-700">
                {product.description}
              </p>
            </div>
          )}

          {/* Occasion Tags */}
          {product.occasionTags.length > 0 && (
            <div className="space-y-3 border-t border-black/15 pt-6">
              <h2 className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500">
                Occasions
              </h2>
              <div className="flex flex-wrap gap-2">
                {product.occasionTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 bg-[#F4F4F4] border border-black/10 sf-mono text-[10px] uppercase tracking-[0.16em] text-black"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Verified Buyer Reviews Section */}
      {reviewsData && (
        <ProductReviewsSection
          productName={product.name}
          reviews={reviewsData.reviews}
          summary={reviewsData.summary}
        />
      )}

      {/* Related Fragrances Section */}
      {relatedProducts.length > 0 && (
        <section className="border-t border-black pt-14 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                From the Same Archive
              </span>
              <SplitHeading
                text="You May Also Appreciate"
                as="h2"
                className="sf-serif text-3xl sm:text-4xl text-black"
              />
            </div>
            <Link
              href="/shop"
              data-cursor="EXPLORE"
              className="sf-mono text-[11px] uppercase tracking-[0.2em] text-black border-b border-black pb-0.5 self-start sm:self-auto"
            >
              View Full Catalogue
            </Link>
          </div>

          <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {relatedProducts.map((rel, idx) => (
              <ProductCard
                key={rel.id}
                product={rel}
                indexLabel={`REL / 0${idx + 1}`}
              />
            ))}
          </StaggerGrid>
        </section>
      )}

      {/* Mobile Sticky Acquisition Bar */}
      {showMobileBar && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-black text-white border-t border-white/20 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="sf-serif text-lg leading-tight truncate">
              {product.name}
            </div>
            <div className="sf-mono text-[11px] text-neutral-300">
              {formatCurrency(product.sellingPrice, product.currency)}
            </div>
          </div>
          <button
            type="button"
            disabled={isOut}
            onClick={handleAdd}
            className="shrink-0 min-h-[48px] px-6 bg-white text-black sf-mono text-[11px] uppercase tracking-[0.18em] font-semibold disabled:opacity-40"
          >
            {isOut ? "Sold Out" : addedFeedback ? "Added ✓" : "Add to Bag"}
          </button>
        </div>
      )}
    </div>
  );
}
