"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
  X,
  AlertTriangle,
} from "lucide-react";
import {
  detectImageFormatFromBytes,
  getOptimizedProductImageUrl,
  isAllowedImageMimeType,
  MAX_PRODUCT_IMAGE_BYTES,
} from "@/lib/media/cloudinary-core";

export interface ProductImageUploaderProps {
  value: string;
  onChange: (nextUrl: string) => void;
  productHint?: string;
  onUploadingChange?: (isUploading: boolean) => void;
  onTempUploadedUrl?: (uploadedUrl: string) => void;
}

export function ProductImageUploader({
  value,
  onChange,
  productHint,
  onUploadingChange,
  onTempUploadedUrl,
}: ProductImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const localObjectUrlRef = useRef<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const revokeLocalPreview = () => {
    if (localObjectUrlRef.current) {
      URL.revokeObjectURL(localObjectUrlRef.current);
      localObjectUrlRef.current = null;
    }
    setLocalPreview(null);
  };

  useEffect(() => {
    return () => {
      if (xhrRef.current) {
        xhrRef.current.abort();
      }
      if (localObjectUrlRef.current) {
        URL.revokeObjectURL(localObjectUrlRef.current);
      }
    };
  }, []);

  const setUploadingState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

  const handleCancelUpload = () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    revokeLocalPreview();
    setUploadingState(false);
    setProgress(0);
    setStatusMessage(null);
    setError("Upload cancelled. Previous image (if any) was preserved.");
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so re-selecting the same file works cleanly
    e.target.value = "";
    if (!file) return;

    setError(null);
    setStatusMessage(null);

    if (file.size === 0) {
      setError("The selected file is empty.");
      return;
    }

    if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
      setError("Image is larger than 5 MB. Please compress or choose a smaller file.");
      return;
    }

    if (!isAllowedImageMimeType(file.type)) {
      setError("Unsupported format. Please select a JPEG, PNG, or WebP photograph.");
      return;
    }

    // Validate actual file signature bytes
    try {
      const headerBuffer = await file.slice(0, 12).arrayBuffer();
      const detected = detectImageFormatFromBytes(new Uint8Array(headerBuffer));
      if (!detected) {
        setError(
          "File contents do not match a valid JPEG, PNG, or WebP image."
        );
        return;
      }
    } catch {
      setError("Unable to read selected file.");
      return;
    }

    // Create instant local preview without erasing `value` until upload succeeds
    revokeLocalPreview();
    const objectUrl = URL.createObjectURL(file);
    localObjectUrlRef.current = objectUrl;
    setLocalPreview(objectUrl);
    setProgress(5);
    setUploadingState(true);

    try {
      // 1. Request short-lived server signature (Owner-only)
      const sigRes = await fetch("/api/products/image-upload-signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mimeType: file.type,
          fileSize: file.size,
          productHint: productHint || null,
        }),
      });

      const sigJson = await sigRes.json().catch(() => null);
      if (!sigRes.ok || !sigJson?.success || !sigJson?.data) {
        throw new Error(
          sigJson?.error || "Unable to authorize image upload."
        );
      }

      const sig = sigJson.data as {
        uploadUrl: string;
        cloudName: string;
        apiKey: string;
        timestamp: number;
        folder: string;
        publicId: string;
        allowedFormats: string;
        signature: string;
      };

      // 2. Direct signed upload to Cloudinary via XHR for real progress & abort support
      const secureUrl = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open("POST", sig.uploadUrl, true);
        xhr.timeout = 45_000;

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(98, Math.max(10, Math.round((evt.loaded / evt.total) * 100)));
            setProgress(pct);
          }
        };

        xhr.onload = () => {
          xhrRef.current = null;
          try {
            const body = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300 && typeof body.secure_url === "string") {
              resolve(body.secure_url);
            } else {
              reject(
                new Error(
                  body?.error?.message || `Cloudinary rejected upload (${xhr.status}).`
                )
              );
            }
          } catch {
            reject(new Error("Invalid response received from Cloudinary."));
          }
        };

        xhr.onerror = () => {
          xhrRef.current = null;
          reject(new Error("Network error while uploading image to Cloudinary."));
        };

        xhr.ontimeout = () => {
          xhrRef.current = null;
          reject(new Error("Upload timed out. Please check your connection and try again."));
        };

        xhr.onabort = () => {
          xhrRef.current = null;
          reject(new Error("__ABORTED__"));
        };

        const formData = new FormData();
        formData.append("file", file);
        formData.append("api_key", sig.apiKey);
        formData.append("timestamp", String(sig.timestamp));
        formData.append("signature", sig.signature);
        formData.append("folder", sig.folder);
        formData.append("public_id", sig.publicId);
        formData.append("allowed_formats", sig.allowedFormats);

        xhr.send(formData);
      });

      setProgress(100);
      revokeLocalPreview();
      onChange(secureUrl);
      onTempUploadedUrl?.(secureUrl);
      setStatusMessage("Image uploaded and ready to save.");
    } catch (err: any) {
      revokeLocalPreview();
      if (err?.message !== "__ABORTED__") {
        setError(
          err?.message || "Image upload failed. Existing image was not changed."
        );
      }
    } finally {
      setUploadingState(false);
    }
  };

  const handleRemove = () => {
    if (uploading) return;
    setError(null);
    setStatusMessage("Image removed. Save product to apply.");
    onChange("");
  };

  const displaySrc =
    localPreview || (value ? getOptimizedProductImageUrl(value, "card") || value : null);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-foreground">
          Product Photograph (Optional)
        </label>
        <span className="text-[11px] text-muted-foreground">
          JPEG, PNG, or WebP · Max 5 MB
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileSelected}
        className="hidden"
      />

      <div className="rounded-2xl border border-[#451E2D]/20 bg-[#F3EBDD]/45 dark:bg-[#1A1317] p-3.5 flex flex-col sm:flex-row items-center gap-4">
        {/* Preview Frame */}
        <div className="w-24 h-28 shrink-0 rounded-xl overflow-hidden border border-[#451E2D]/20 bg-[#F3EBDD] flex items-center justify-center relative">
          {displaySrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={displaySrc}
              alt={productHint || "Perfume preview"}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-center px-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo/avencia-mark-dark.png"
                alt=""
                aria-hidden="true"
                className="w-4 h-auto opacity-70 mb-1"
              />
              <span className="text-[9px] uppercase tracking-[0.16em] text-[#451E2D]/70">
                No Photo
              </span>
            </div>
          )}

          {uploading && (
            <div className="absolute inset-0 bg-[#451E2D]/75 flex flex-col items-center justify-center text-[#F3EBDD] gap-1">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="text-[10px] font-semibold">{progress}%</span>
            </div>
          )}
        </div>

        {/* Controls & Status */}
        <div className="flex-1 min-w-0 w-full space-y-2.5 text-center sm:text-left">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Upload your finished bottle photograph. Storefront cards and product pages
            automatically optimize it for fast mobile loading.
          </p>

          {uploading && (
            <div className="w-full h-1.5 rounded-full bg-[#451E2D]/15 overflow-hidden">
              <div
                className="h-full bg-[#451E2D] transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            {uploading ? (
              <button
                type="button"
                onClick={handleCancelUpload}
                className="h-9 px-3.5 rounded-xl border border-destructive/40 text-destructive text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-destructive/10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel Upload</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-4 rounded-xl bg-[#451E2D] text-[#F3EBDD] hover:bg-[#341521] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  {value ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Replace Photo</span>
                    </>
                  ) : (
                    <>
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </>
                  )}
                </button>

                {value && (
                  <button
                    type="button"
                    onClick={handleRemove}
                    className="h-9 px-3.5 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </>
            )}
          </div>

          {statusMessage && !error && (
            <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center justify-center sm:justify-start gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {error && (
            <div className="text-[11px] font-medium text-destructive flex items-center justify-center sm:justify-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
