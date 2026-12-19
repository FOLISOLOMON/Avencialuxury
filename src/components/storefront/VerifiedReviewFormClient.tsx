"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ShieldCheck, Star } from "lucide-react";
import { ProductImage } from "./ProductImage";
import {
  REVIEW_LONGEVITY_OPTIONS,
  REVIEW_PROJECTION_OPTIONS,
  type ReviewLongevityType,
  type ReviewProjectionType,
  type ReviewTokenEvaluationState,
} from "@/lib/services/verified-reviews-core";

interface VerifiedReviewFormClientProps {
  token: string;
  initialState: ReviewTokenEvaluationState;
  initialContext: {
    reviewerDisplayName: string;
    product: {
      id: string;
      name: string;
      brand: string | null;
      size: string | null;
      concentration: string | null;
      imageUrl: string | null;
    };
    expiresAt: string | null;
  } | null;
}

export function VerifiedReviewFormClient({
  token,
  initialState,
  initialContext,
}: VerifiedReviewFormClientProps) {
  const [rating, setRating] = useState<number>(0);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [longevity, setLongevity] = useState<ReviewLongevityType | "">("");
  const [projection, setProjection] = useState<ReviewProjectionType | "">("");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (initialState !== "VALID" || !initialContext) {
    const messages: Record<
      Exclude<ReviewTokenEvaluationState, "VALID">,
      { title: string; body: string }
    > = {
      ALREADY_SUBMITTED: {
        title: "Review Already Received",
        body: "Thank you — a verified review has already been submitted for this purchase.",
      },
      REVOKED: {
        title: "Review Link Revoked",
        body: "This review invitation has been cancelled by Avencia Luxury.",
      },
      EXPIRED: {
        title: "Review Link Expired",
        body: "This review invitation has passed its 30-day window. Please reach out on WhatsApp if you would like a fresh link.",
      },
      INVALID: {
        title: "Invalid Review Link",
        body: "We could not verify this review invitation link. Please check the link from your WhatsApp message.",
      },
    };

    const info = messages[initialState === "VALID" ? "INVALID" : initialState];

    return (
      <div className="max-w-xl mx-auto px-4 sm:px-8 py-16 sm:py-24">
        <div className="border border-black bg-white p-8 sm:p-10 space-y-5 text-center">
          <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
            Avencia Client Verification
          </span>
          <h1 className="sf-serif text-3xl sm:text-4xl text-black font-normal">
            {info.title}
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed">{info.body}</p>
          <div className="pt-2">
            <Link
              href="/shop"
              className="sf-btn-ink sf-btn-ink-neutral inline-flex items-center justify-center h-11 px-7 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em]"
            >
              Return to Boutique
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-8 py-16 sm:py-24">
        <div className="border border-black bg-white p-8 sm:p-10 space-y-6 text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 border border-black bg-[#F4F4F4] mx-auto">
            <CheckCircle2 className="w-6 h-6 text-black" />
          </div>
          <div className="space-y-2">
            <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
              Verified Purchase Review Received
            </span>
            <h1 className="sf-serif text-3xl sm:text-4xl text-black font-normal">
              Thank You, {initialContext.reviewerDisplayName}
            </h1>
          </div>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Your experience with{" "}
            <strong className="text-black">{initialContext.product.name}</strong>{" "}
            has been recorded. Our team will check your review briefly before
            publishing it to the boutique catalogue.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3">
            <Link
              href="/shop"
              className="sf-btn-ink sf-btn-ink-neutral inline-flex items-center justify-center h-11 px-7 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em]"
            >
              Explore Fragrances
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating < 1 || rating > 5) {
      setError("Please tap a star rating from 1 to 5 before submitting.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/storefront/reviews/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          longevity: longevity || null,
          projection: projection || null,
          comments: comments.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error || "Unable to submit your review. Please try again.");
      }
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || "Unable to submit your review.");
    } finally {
      setSubmitting(false);
    }
  };

  const activeStar = hoveredRating || rating;

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-8">
      <div className="space-y-2 border-b border-black pb-6">
        <div className="inline-flex items-center gap-2 sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-600">
          <ShieldCheck className="w-3.5 h-3.5 text-black" />
          <span>Verified Avencia Purchase Invitation</span>
        </div>
        <h1 className="sf-serif text-4xl sm:text-5xl font-normal text-black leading-[1.02]">
          Share Your Fragrance Experience
        </h1>
        <p className="text-sm text-neutral-600">
          Hello <strong className="text-black">{initialContext.reviewerDisplayName}</strong>,
          your verified feedback helps fellow fragrance lovers choose with confidence.
        </p>
      </div>

      {/* Purchased Product Summary */}
      <div className="border border-black/20 bg-[#F4F4F4] p-4 sm:p-5 flex items-center gap-4">
        <div className="w-20 h-24 shrink-0 border border-black/15 bg-white overflow-hidden">
          <ProductImage
            src={initialContext.product.imageUrl}
            alt={initialContext.product.name}
            sizeLabel={initialContext.product.size}
            variant="card"
          />
        </div>
        <div className="min-w-0 space-y-1">
          {initialContext.product.brand && (
            <span className="sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 block">
              {initialContext.product.brand}
            </span>
          )}
          <div className="sf-serif text-2xl text-black leading-snug">
            {initialContext.product.name}
          </div>
          {(initialContext.product.size || initialContext.product.concentration) && (
            <div className="sf-mono text-[10px] uppercase tracking-[0.16em] text-neutral-600">
              {[initialContext.product.size, initialContext.product.concentration]
                .filter(Boolean)
                .join(" · ")}
            </div>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8 border border-black bg-white p-6 sm:p-8">
        {/* 1. Overall Rating (Required) */}
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <label className="sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
              1. Overall Impression *
            </label>
            {activeStar > 0 && (
              <span className="sf-mono text-[11px] text-neutral-600">
                {activeStar} / 5 Stars
              </span>
            )}
          </div>
          <div className="flex items-center gap-2" role="radiogroup" aria-label="Overall rating">
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = star <= activeStar;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoveredRating(star)}
                  onMouseLeave={() => setHoveredRating(0)}
                  aria-label={`${star} star${star === 1 ? "" : "s"}`}
                  aria-checked={rating === star}
                  role="radio"
                  className={`w-12 h-12 border flex items-center justify-center transition-colors ${
                    filled
                      ? "bg-black border-black text-white"
                      : "bg-white border-black/25 text-neutral-400 hover:border-black hover:text-black"
                  }`}
                >
                  <Star className={`w-5 h-5 ${filled ? "fill-current" : ""}`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Fragrance Longevity (Optional) */}
        <div className="space-y-3 border-t border-black/15 pt-6">
          <label className="block sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
            2. Fragrance Longevity <span className="text-neutral-400">(Optional)</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {REVIEW_LONGEVITY_OPTIONS.map((opt) => {
              const active = longevity === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLongevity(active ? "" : opt.value)}
                  className={`min-h-10 px-3 py-2 border text-left sf-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${
                    active
                      ? "bg-black text-white border-black"
                      : "bg-white text-black border-black/20 hover:border-black"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Fragrance Projection (Optional) */}
        <div className="space-y-3 border-t border-black/15 pt-6">
          <label className="block sf-mono text-[10px] uppercase tracking-[0.22em] text-black">
            3. Projection &amp; Scent Trail <span className="text-neutral-400">(Optional)</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {REVIEW_PROJECTION_OPTIONS.map((opt) => {
              const active = projection === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setProjection(active ? "" : opt.value)}
                  className={`min-h-10 px-3 py-2 border text-center sf-mono text-[10px] uppercase tracking-[0.16em] transition-colors ${
                    active
                      ? "bg-black text-white border-black"
                      : "bg-white text-black border-black/20 hover:border-black"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Optional Written Experience */}
        <div className="space-y-2 border-t border-black/15 pt-6">
          <label
            htmlFor="verified-review-comments"
            className="block sf-mono text-[10px] uppercase tracking-[0.22em] text-black"
          >
            4. Your Experience <span className="text-neutral-400">(Optional)</span>
          </label>
          <textarea
            id="verified-review-comments"
            rows={4}
            maxLength={2000}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="How did the scent wear on your skin or clothes? Did you receive compliments?"
            className="w-full p-3.5 border border-black/25 bg-white text-sm text-black placeholder:text-neutral-400 focus:outline-none focus:border-black"
          />
          <div className="sf-mono text-[10px] text-neutral-400 text-right">
            {comments.length} / 2000
          </div>
        </div>

        {error && (
          <div className="p-3.5 border border-black bg-[#F4F4F4] text-xs text-black">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="sf-btn-ink sf-btn-ink-neutral w-full h-12 bg-black text-white sf-mono text-[11px] uppercase tracking-[0.2em] font-medium disabled:opacity-50"
        >
          {submitting ? "Submitting Review..." : "Submit Verified Review"}
        </button>
      </form>
    </div>
  );
}
