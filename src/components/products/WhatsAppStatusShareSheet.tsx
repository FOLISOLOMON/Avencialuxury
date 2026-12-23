"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Share2,
} from "lucide-react";
import { Sheet, Button, Textarea } from "@/components/ui";
import {
  buildStorefrontProductUrl,
  buildWhatsAppStatusCaption,
} from "@/lib/storefront/urls";
import { getOptimizedProductImageUrl } from "@/lib/media/cloudinary-core";
import { formatCurrency } from "@/lib/utils";
import {
  renderWhatsAppStatusPoster,
  type StatusPosterTheme,
} from "@/lib/products/status-poster";

export interface ShareableProductItem {
  id: string;
  name: string;
  brand?: string | null;
  category?: string | null;
  size?: string | null;
  shade?: string | null;
  finish?: string | null;
  concentration?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  sellingPrice: number;
  currency?: string | null;
  availableQuantity?: number | null;
  isActive?: boolean | null;
}

interface WhatsAppStatusShareSheetProps {
  product: ShareableProductItem | null;
  isOpen: boolean;
  onClose: () => void;
}

export function WhatsAppStatusShareSheet({
  product,
  isOpen,
  onClose,
}: WhatsAppStatusShareSheetProps) {
  const [theme, setTheme] = useState<StatusPosterTheme>("obsidian");
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterLoading, setPosterLoading] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [copiedKind, setCopiedKind] = useState<"link" | "caption" | null>(null);

  const productUrl = useMemo(() => {
    if (!product) return null;
    const origin =
      typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : undefined;
    return buildStorefrontProductUrl(
      {
        id: product.id,
        name: product.name,
        isActive: product.isActive,
        sellingPrice: product.sellingPrice,
      },
      origin
    );
  }, [product]);

  const previewHost = useMemo(() => {
    if (!productUrl) return "avencialuxury.vercel.app";
    try {
      return new URL(productUrl).host;
    } catch {
      return "avencialuxury.vercel.app";
    }
  }, [productUrl]);

  useEffect(() => {
    if (!isOpen || !product) return;
    setCaption(buildWhatsAppStatusCaption(product, productUrl));
    setCopiedKind(null);
  }, [isOpen, product, productUrl]);

  useEffect(() => {
    if (!isOpen || !product) {
      setPosterUrl(null);
      setPosterBlob(null);
      setPosterError(null);
      return;
    }
    let cancelled = false;
    setPosterLoading(true);
    setPosterError(null);
    renderWhatsAppStatusPoster(product, theme)
      .then((res) => {
        if (cancelled) return;
        setPosterUrl(res.dataUrl);
        setPosterBlob(res.blob);
      })
      .catch((err) => {
        if (cancelled) return;
        setPosterError(
          err instanceof Error ? err.message : "Could not generate status poster."
        );
      })
      .finally(() => {
        if (!cancelled) setPosterLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, product, theme]);

  if (!product) return null;

  const detailLine = [
    product.brand,
    product.category,
    product.shade,
    product.finish,
    product.size,
    product.concentration,
  ]
    .filter(Boolean)
    .join(" · ");

  const previewImageUrl = product.imageUrl
    ? getOptimizedProductImageUrl(product.imageUrl, "card") || product.imageUrl
    : null;

  const handleCopy = async (text: string, kind: "link" | "caption") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((prev) => (prev === kind ? null : prev));
      }, 2000);
    } catch {
      // Fallback
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((prev) => (prev === kind ? null : prev));
      }, 2000);
    }
  };

  const handleDownloadPoster = () => {
    if (!posterUrl) return;
    const slug = product.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    const link = document.createElement("a");
    link.href = posterUrl;
    link.download = `${slug || "avencia-product"}-status.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleNativeSharePoster = async () => {
    if (!posterBlob || typeof navigator === "undefined" || !navigator.share) return;
    try {
      const file = new File([posterBlob], "avencia-status.png", {
        type: "image/png",
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: product.name,
          text: caption,
        });
        return;
      }
      await navigator.share({
        title: product.name,
        text: caption,
        url: productUrl || undefined,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(caption)}`;
  const isInactive = product.isActive === false;
  const isOutOfStock =
    typeof product.availableQuantity === "number" && product.availableQuantity <= 0;
  const hasNoImage = !product.imageUrl;

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="Share for WhatsApp Status"
      description="Copy a rich link preview or download a 9:16 Status poster with price & details"
    >
      <div className="space-y-5 pt-2">
        {/* Status Warnings */}
        {(isInactive || isOutOfStock || hasNoImage) && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-1 text-xs text-foreground">
            {isInactive && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  This product is archived, so its public storefront link is disabled. Restore it before posting the link.
                </span>
              </div>
            )}
            {!isInactive && isOutOfStock && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Currently out of stock. Customers opening the link will see the Restock Waitlist form.
                </span>
              </div>
            )}
            {hasNoImage && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  No product photo uploaded yet. A branded Avencia monogram card will be used for the link preview and poster.
                </span>
              </div>
            )}
          </div>
        )}

        {/* 1. WhatsApp Link Preview Card */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-foreground uppercase tracking-wide">
            1. Website Link Preview
          </div>
          <div className="rounded-xl border border-border overflow-hidden bg-muted/40">
            {previewImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewImageUrl}
                alt={product.name}
                className="w-full h-40 object-cover bg-secondary"
              />
            ) : (
              <div className="w-full h-36 bg-black text-white flex flex-col items-center justify-center px-4 text-center">
                <span className="text-[10px] tracking-[0.25em] text-neutral-400 uppercase">
                  Avencia Luxury
                </span>
                <span className="text-lg font-semibold mt-1 line-clamp-1">
                  {product.name}
                </span>
                <span className="text-sm font-bold mt-1">
                  {formatCurrency(product.sellingPrice, product.currency || "GHS")}
                </span>
              </div>
            )}
            <div className="p-3 space-y-0.5 bg-card border-t border-border">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {previewHost}
              </div>
              <div className="text-sm font-bold text-foreground leading-snug">
                {product.name} —{" "}
                {formatCurrency(product.sellingPrice, product.currency || "GHS")}
              </div>
              {detailLine && (
                <div className="text-xs text-muted-foreground line-clamp-1">
                  {detailLine}
                </div>
              )}
            </div>
          </div>

          {productUrl && (
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={productUrl}
                className="flex-1 h-9 px-3 rounded-lg border border-border bg-muted/40 text-xs font-mono text-foreground truncate"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleCopy(productUrl, "link")}
                className="gap-1.5 shrink-0"
              >
                {copiedKind === "link" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-success" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </Button>
            </div>
          )}
        </div>

        {/* 2. Ready-to-Post Caption */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-foreground uppercase tracking-wide">
            2. Caption &amp; Link
          </div>
          <Textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={4}
            className="text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => handleCopy(caption, "caption")}
              className="gap-1.5 flex-1"
            >
              {copiedKind === "caption" ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Caption Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Caption &amp; Link</span>
                </>
              )}
            </Button>
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold text-foreground hover:bg-secondary transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Open WhatsApp</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* 3. Downloadable 9:16 WhatsApp Status Poster */}
        <div className="space-y-3 pt-2 border-t border-border">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-foreground uppercase tracking-wide">
              3. Status Poster (9:16 Image)
            </div>
            <div className="inline-flex p-0.5 rounded-lg border border-border bg-muted text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setTheme("obsidian")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  theme === "obsidian"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Dark
              </button>
              <button
                type="button"
                onClick={() => setTheme("alabaster")}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  theme === "alabaster"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Light
              </button>
            </div>
          </div>

          <div className="flex justify-center bg-muted/40 border border-border rounded-xl p-3">
            {posterLoading ? (
              <div className="w-[180px] aspect-[9/16] rounded-lg bg-secondary flex items-center justify-center text-xs text-muted-foreground">
                Generating poster...
              </div>
            ) : posterError ? (
              <div className="w-full py-6 text-center text-xs text-destructive">
                {posterError}
              </div>
            ) : posterUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={posterUrl}
                alt={`${product.name} WhatsApp Status poster`}
                className="w-[190px] aspect-[9/16] rounded-lg border border-border shadow-md object-contain"
              />
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="md"
              variant="primary"
              disabled={!posterUrl || posterLoading}
              onClick={handleDownloadPoster}
              className="gap-1.5 flex-1"
            >
              <Download className="w-4 h-4" />
              <span>Download Status Image</span>
            </Button>
            {canNativeShare && (
              <Button
                type="button"
                size="md"
                variant="outline"
                disabled={!posterBlob || posterLoading}
                onClick={handleNativeSharePoster}
                className="gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
