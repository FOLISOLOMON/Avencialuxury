"use client";

import React from "react";
import { ShieldCheck, Star } from "lucide-react";
import type {
  ApprovedProductReviewSummary,
  ApprovedPublicReviewDTO,
  ReviewLongevityType,
  ReviewProjectionType,
} from "@/lib/services/verified-reviews-core";
import {
  REVIEW_LONGEVITY_OPTIONS,
  REVIEW_PROJECTION_OPTIONS,
} from "@/lib/services/verified-reviews-core";

const LONGEVITY_LABELS = new Map<ReviewLongevityType, string>(
  REVIEW_LONGEVITY_OPTIONS.map((o) => [o.value, o.label])
);
const PROJECTION_LABELS = new Map<ReviewProjectionType, string>(
  REVIEW_PROJECTION_OPTIONS.map((o) => [o.value, o.label])
);

interface ProductReviewsSectionProps {
  productName: string;
  reviews: ApprovedPublicReviewDTO[];
  summary: ApprovedProductReviewSummary;
}

export function ProductReviewsSection({
  productName,
  reviews,
  summary,
}: ProductReviewsSectionProps) {
  const hasReviews = summary.totalCount > 0 && summary.averageRating !== null;

  return (
    <section
      id="verified-reviews"
      className="border-t border-black pt-14 space-y-8"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
            Client Impressions
          </span>
          <h2 className="sf-serif text-3xl sm:text-4xl font-normal text-black">
            Verified Buyer Reviews
          </h2>
        </div>

        {hasReviews && (
          <div className="inline-flex items-center gap-4 border border-black px-4 py-2.5 bg-[#F4F4F4] self-start md:self-auto">
            <div className="flex items-center gap-1.5">
              <Star className="w-4 h-4 fill-black text-black" />
              <span className="sf-serif text-2xl text-black leading-none">
                {summary.averageRating!.toFixed(1)}
              </span>
              <span className="sf-mono text-[10px] text-neutral-500">/ 5.0</span>
            </div>
            <span className="h-4 w-px bg-black/20" aria-hidden="true" />
            <span className="sf-mono text-[10px] uppercase tracking-[0.18em] text-black">
              {summary.totalCount} Verified{" "}
              {summary.totalCount === 1 ? "Review" : "Reviews"}
            </span>
          </div>
        )}
      </div>

      {!hasReviews ? (
        <div className="border border-black/15 bg-[#F4F4F4] p-8 sm:p-10 text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 sf-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">
            <ShieldCheck className="w-3.5 h-3.5 text-black" />
            <span>Authenticated Reviews Only</span>
          </div>
          <p className="sf-serif text-2xl text-black">
            No published buyer reviews for {productName} yet.
          </p>
          <p className="text-xs text-neutral-600 max-w-md mx-auto leading-relaxed">
            Avencia only publishes verified reviews from confirmed client purchases.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Scent Performance Breakdown */}
          <div className="lg:col-span-4 border border-black/20 bg-[#F4F4F4] p-6 space-y-6 self-start">
            <div className="space-y-3">
              <h3 className="sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
                Reported Longevity
              </h3>
              <div className="space-y-2">
                {summary.longevityBreakdown.map((row) => {
                  const totalRatedLongevity = summary.longevityBreakdown.reduce(
                    (s, r) => s + r.count,
                    0
                  );
                  const pct =
                    totalRatedLongevity > 0
                      ? Math.round((row.count / totalRatedLongevity) * 100)
                      : 0;
                  return (
                    <div key={row.value} className="space-y-1">
                      <div className="flex justify-between sf-mono text-[10px] text-neutral-700">
                        <span>{row.label}</span>
                        <span>{row.count}</span>
                      </div>
                      <div className="h-1 bg-black/10 overflow-hidden">
                        <div
                          className="h-full bg-black transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 border-t border-black/15 pt-5">
              <h3 className="sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
                Reported Projection
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {summary.projectionBreakdown.map((row) => (
                  <div
                    key={row.value}
                    className="border border-black/15 bg-white p-2.5 text-center"
                  >
                    <div className="sf-serif text-xl text-black leading-none">
                      {row.count}
                    </div>
                    <div className="sf-mono text-[9px] uppercase tracking-[0.16em] text-neutral-500 mt-1">
                      {row.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Individual Verified Reviews */}
          <div className="lg:col-span-8 space-y-4">
            {reviews.map((rev) => (
              <article
                key={rev.id}
                className="border border-black/15 bg-white p-6 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-medium text-black">
                      {rev.reviewerDisplayName}
                    </span>
                    {rev.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-black text-white sf-mono text-[9px] uppercase tracking-[0.16em]">
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verified Avencia Buyer</span>
                      </span>
                    )}
                  </div>
                  <span className="sf-mono text-[10px] text-neutral-500">
                    {new Date(rev.submittedAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <div
                    className="flex items-center gap-0.5"
                    aria-label={`${rev.rating} out of 5 stars`}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`w-3.5 h-3.5 ${
                          n <= rev.rating
                            ? "fill-black text-black"
                            : "text-neutral-300"
                        }`}
                      />
                    ))}
                  </div>

                  {rev.longevity && (
                    <span className="px-2.5 py-0.5 bg-[#F4F4F4] border border-black/10 sf-mono text-[10px] uppercase tracking-[0.14em] text-black">
                      Longevity: {LONGEVITY_LABELS.get(rev.longevity) || rev.longevity}
                    </span>
                  )}
                  {rev.projection && (
                    <span className="px-2.5 py-0.5 bg-[#F4F4F4] border border-black/10 sf-mono text-[10px] uppercase tracking-[0.14em] text-black">
                      Projection: {PROJECTION_LABELS.get(rev.projection) || rev.projection}
                    </span>
                  )}
                </div>

                {rev.comments && (
                  <p className="text-sm text-neutral-700 leading-relaxed pt-1">
                    {rev.comments}
                  </p>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
