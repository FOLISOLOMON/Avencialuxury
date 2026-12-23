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
  fallbackLabel?: string | null;
  className?: string;
  aspectClassName?: string;
  variant?: StorefrontImageVariant;
  priority?: boolean;
  darkSurface?: boolean;
}

export function ProductImage({
  src,
  alt,
  sizeLabel,
  fallbackLabel,
  className = "",
  aspectClassName = "aspect-[4/5]",
  variant = "card",
  priority = false,
  darkSurface = false,
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const optimizedSrc = getOptimizedProductImageUrl(src, variant);
  const showImage = Boolean(optimizedSrc && !failed);

  return (
    <div
      className={`relative overflow-hidden border ${
        darkSurface
          ? "bg-[#0D0D0D] border-white/15"
          : "bg-[#F4F4F4] border-black/[0.08]"
      } ${aspectClassName} ${className}`}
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
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
      ) : (
        <div
          className={`h-full w-full flex flex-col items-center justify-center p-6 text-center relative ${
            darkSurface
              ? "bg-gradient-to-b from-[#111111] to-[#050505] text-white"
              : "bg-gradient-to-b from-[#F7F7F7] to-[#EBEBEB] text-black"
          }`}
        >
          {/* Architectural Monochrome Flacon Monolith */}
          <div
            className={`relative w-28 sm:w-32 aspect-[3/4] border flex flex-col items-center justify-between py-4 px-3 ${
              darkSurface
                ? "border-white/25 bg-black/70"
                : "border-black/20 bg-white/90"
            }`}
          >
            {/* Geometric cap silhouette */}
            <div
              aria-hidden="true"
              className={`w-8 h-3 -mt-6 border ${
                darkSurface
                  ? "bg-white border-white"
                  : "bg-black border-black"
              }`}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/avencia-mark-dark.png"
              alt=""
              aria-hidden="true"
              className={`w-5 h-auto opacity-85 ${
                darkSurface ? "brightness-0 invert" : "brightness-0"
              }`}
            />
            <span className="sf-serif text-xs sm:text-sm leading-tight line-clamp-2 font-medium tracking-tight">
              {alt}
            </span>
            <span
              className={`sf-mono text-[9px] uppercase tracking-[0.22em] ${
                darkSurface ? "text-neutral-400" : "text-neutral-500"
              }`}
            >
              {sizeLabel || fallbackLabel || "AVENCIA"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
