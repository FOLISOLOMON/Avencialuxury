"use client";

import React, { useEffect, useState } from "react";
import {
  getOptimizedProductImageUrl,
  type StorefrontImageVariant,
} from "@/lib/media/cloudinary-core";

interface ProductImageProps {
  src?: string | null;
  alt: string;
  sizeLabel?: string | null;
  className?: string;
  aspectClassName?: string;
  variant?: StorefrontImageVariant;
  priority?: boolean;
}

export function ProductImage({
  src,
  alt,
  sizeLabel,
  className = "",
  aspectClassName = "aspect-[4/5]",
  variant = "card",
  priority = false,
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const optimizedSrc = getOptimizedProductImageUrl(src, variant);
  const showImage = Boolean(optimizedSrc && !failed);

  return (
    <div
      className={`relative overflow-hidden bg-[#EAE0CE] border border-[#451E2D]/10 ${aspectClassName} ${className}`}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={optimizedSrc!}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#EFE6D6] to-[#E5D8C3]">
          {/* Restrained Quiet Luxury Monogram Vessel Placeholder */}
          <div className="w-20 h-28 rounded-t-full rounded-b-xl border border-[#451E2D]/20 bg-[#F3EBDD]/80 flex flex-col items-center justify-center px-3 shadow-[0_8px_24px_-12px_rgba(69,30,45,0.25)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-mark-dark.png"
              alt=""
              aria-hidden="true"
              className="w-5 h-auto opacity-80 mb-2"
            />
            <span
              className="text-[11px] leading-tight text-[#451E2D] line-clamp-2 font-medium"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {alt}
            </span>
          </div>
          {sizeLabel && (
            <span className="mt-3 text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
              {sizeLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
