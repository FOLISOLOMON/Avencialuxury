"use client";

import React, { useState } from "react";
import { ArrowRight, Monitor, Smartphone, X } from "lucide-react";
import { getOptimizedMarketingImageUrl } from "@/lib/media/cloudinary-core";
import {
  MARKETING_CAMPAIGN_TYPE_LABELS,
  type MarketingCampaignTypeValue,
  type MarketingDestinationTypeValue,
  type MarketingPlacementValue,
} from "@/lib/marketing/marketing-core";

export interface CampaignPreviewProps {
  type: MarketingCampaignTypeValue;
  headline?: string | null;
  message?: string | null;
  announcementText?: string | null;
  imageUrl?: string | null;
  buttonText?: string | null;
  destinationType?: MarketingDestinationTypeValue;
  placements: MarketingPlacementValue[];
  initialDevice?: "desktop" | "mobile";
}

export function CampaignPreview({
  type,
  headline,
  message,
  announcementText,
  imageUrl,
  buttonText,
  destinationType = "SHOP_ALL",
  placements,
  initialDevice = "desktop",
}: CampaignPreviewProps) {
  const [device, setDevice] = useState<"desktop" | "mobile">(initialDevice);
  const hasBanner = placements.includes("HOMEPAGE_BANNER");
  const hasAnnouncement = placements.includes("ANNOUNCEMENT_BAR");
  const hasCta = destinationType !== "NONE";

  const optimizedImage = imageUrl
    ? getOptimizedMarketingImageUrl(imageUrl, device === "mobile" ? "mobile" : "preview") ||
      imageUrl
    : null;

  const typeLabel = MARKETING_CAMPAIGN_TYPE_LABELS[type] || "Featured Campaign";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <span className="text-xs font-semibold text-foreground block">
            Storefront Live Presentation Preview
          </span>
          <span className="text-[11px] text-muted-foreground">
            Simulated customer view in Avencia Burgundy, Ivory &amp; Obsidian
          </span>
        </div>

        <div
          className="inline-flex items-center p-0.5 rounded-full bg-secondary border border-border"
          role="group"
          aria-label="Preview viewport"
        >
          <button
            type="button"
            onClick={() => setDevice("desktop")}
            className={`h-7 px-3 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
              device === "desktop"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setDevice("mobile")}
            className={`h-7 px-3 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
              device === "mobile"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Mobile</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-neutral-100 dark:bg-neutral-900/70 p-3 sm:p-4 flex justify-center overflow-x-auto">
        <div
          className={`bg-white text-black border border-black/15 shadow-sm overflow-hidden transition-all duration-200 ${
            device === "mobile" ? "w-[360px] max-w-full rounded-2xl" : "w-full rounded-xl"
          }`}
        >
          {/* Announcement Bar Preview */}
          {hasAnnouncement && (
            <div className="bg-[#451E2D] text-[#F3EBDD] px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 border-b border-[#F3EBDD]/15">
              <div className="flex-1 min-w-0 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-center">
                <span className="text-[11px] sm:text-xs font-medium leading-snug">
                  {announcementText?.trim() ||
                    "Your announcement notice will appear here in crisp ivory over burgundy."}
                </span>
                {hasCta && (
                  <span className="text-[10px] uppercase tracking-[0.18em] underline underline-offset-4 font-semibold shrink-0">
                    {buttonText?.trim() || "Explore"}
                  </span>
                )}
              </div>
              <span
                aria-hidden="true"
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#F3EBDD]/80 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </span>
            </div>
          )}

          {/* Simulated Storefront Header Chrome */}
          <div className="px-4 py-3 border-b border-black/10 flex items-center justify-between bg-white">
            <span className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
              Shop · Collections
            </span>
            <span className="font-serif text-sm tracking-[0.18em] uppercase text-black">
              AVENCIA
            </span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
              Bag [0]
            </span>
          </div>

          {/* Homepage Banner Preview */}
          {hasBanner ? (
            <div className="p-3 sm:p-5 bg-white">
              <div
                className={`border border-[#451E2D]/20 bg-[#F3EBDD]/45 overflow-hidden grid ${
                  device === "mobile" ? "grid-cols-1" : "grid-cols-12"
                }`}
              >
                <div
                  className={`${
                    device === "mobile" ? "" : "col-span-6"
                  } p-5 sm:p-7 flex flex-col justify-between gap-4 bg-[#120A0E] text-[#F3EBDD]`}
                >
                  <div className="space-y-2.5">
                    <span className="inline-block text-[9px] uppercase tracking-[0.26em] text-[#F3EBDD]/75 border border-[#F3EBDD]/25 px-2.5 py-1">
                      {typeLabel}
                    </span>
                    <h4
                      className={`font-serif font-normal leading-[1.04] tracking-tight text-white ${
                        device === "mobile" ? "text-2xl" : "text-3xl"
                      }`}
                    >
                      {headline?.trim() || "Signature Fragrance Showcase Headline"}
                    </h4>
                    {(message?.trim() || !headline?.trim()) && (
                      <p className="text-xs text-[#F3EBDD]/80 leading-relaxed line-clamp-3">
                        {message?.trim() ||
                          "Supporting editorial copy invites clients to discover curated perfumes currently available in Accra."}
                      </p>
                    )}
                  </div>

                  {hasCta && (
                    <div>
                      <span className="inline-flex items-center gap-2 bg-[#F3EBDD] text-[#451E2D] px-4 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold">
                        <span>{buttonText?.trim() || "Explore Collection"}</span>
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    </div>
                  )}
                </div>

                <div
                  className={`${
                    device === "mobile" ? "h-44" : "col-span-6 min-h-[220px]"
                  } bg-[#451E2D]/10 relative flex items-center justify-center overflow-hidden`}
                >
                  {optimizedImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={optimizedImage}
                      alt={headline || "Campaign preview"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#451E2D] text-[#F3EBDD] flex flex-col items-center justify-center p-6 text-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/logo/avencia-mark-light.png"
                        alt=""
                        aria-hidden="true"
                        className="w-8 h-auto opacity-90"
                      />
                      <span className="text-[10px] uppercase tracking-[0.26em] text-[#F3EBDD]/80">
                        A Scent Worth Remembering.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-neutral-500">
              Announcement-only notice — no homepage promotional banner is displayed.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
