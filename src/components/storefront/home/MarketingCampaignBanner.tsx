"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getOptimizedMarketingImageUrl } from "@/lib/media/cloudinary-core";
import {
  MARKETING_CAMPAIGN_TYPE_LABELS,
  type PublicBannerDto,
} from "@/lib/marketing/marketing-core";
import { trackMarketingCtaClick } from "../MarketingAnnouncementBar";

export function MarketingCampaignBanner({
  banner,
}: {
  banner?: PublicBannerDto | null;
}) {
  const [imageError, setImageError] = useState(false);

  if (!banner || !banner.headline) {
    return null;
  }

  const desktopSrc = banner.imageUrl
    ? getOptimizedMarketingImageUrl(banner.imageUrl, "desktop") || banner.imageUrl
    : null;
  const mobileSrc = banner.imageUrl
    ? getOptimizedMarketingImageUrl(banner.imageUrl, "mobile") || banner.imageUrl
    : null;

  const showArtwork = Boolean(desktopSrc && !imageError);
  const typeLabel = MARKETING_CAMPAIGN_TYPE_LABELS[banner.type] || "Avencia Spotlight";

  return (
    <section
      aria-label="Featured Avencia promotion"
      data-campaign-banner={banner.id}
      className="bg-white text-black border-b border-black/15"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-black/15 bg-white overflow-hidden">
          {/* Editorial Copy Column */}
          <div className="lg:col-span-6 bg-black text-white p-6 sm:p-11 lg:p-14 flex flex-col justify-between gap-6 sm:gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-white border border-white/25 bg-white/10 px-3 py-1">
                  {typeLabel}
                </span>
                <span className="sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-400">
                  Maison Selection
                </span>
              </div>

              <h2 className="sf-serif text-3xl sm:text-5xl font-normal text-white leading-[1.02] tracking-tight">
                {banner.headline}
              </h2>

              {banner.message && (
                <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed max-w-xl">
                  {banner.message}
                </p>
              )}
            </div>

            {banner.ctaHref && (
              <div className="pt-2">
                <Link
                  href={banner.ctaHref}
                  data-cursor="EXPLORE"
                  onClick={() => trackMarketingCtaClick(banner.id)}
                  className="sf-btn-ink sf-btn-ink-neutral h-12 px-7 bg-white text-black hover:text-white sf-mono text-[11px] uppercase tracking-[0.2em] font-semibold inline-flex items-center justify-center gap-2.5 transition-colors motion-reduce:transition-none"
                >
                  <span>{banner.buttonText || "Explore Collection"}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>

          {/* Responsive Artwork / Editorial Fallback Column */}
          <div className="lg:col-span-6 relative aspect-[16/10] sm:aspect-[16/9] lg:aspect-auto lg:min-h-[420px] max-h-[480px] bg-neutral-950 flex items-center justify-center overflow-hidden">
            {showArtwork ? (
              <picture className="w-full h-full block">
                {mobileSrc && (
                  <source media="(max-width: 767px)" srcSet={mobileSrc} />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={desktopSrc!}
                  alt={banner.headline}
                  onError={() => setImageError(true)}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-700 hover:scale-[1.02] motion-reduce:transition-none motion-reduce:hover:scale-100"
                />
              </picture>
            ) : (
              <div className="w-full h-full p-10 flex flex-col items-center justify-center text-center gap-4 bg-neutral-950 text-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logo/avencia-mark-light.png"
                  alt=""
                  aria-hidden="true"
                  className="w-12 h-auto opacity-90"
                />
                <div className="space-y-1">
                  <p className="sf-serif italic text-2xl sm:text-3xl text-white">
                    A Scent Worth Remembering.
                  </p>
                  <p className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400">
                    Avencia Luxury · Accra
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
