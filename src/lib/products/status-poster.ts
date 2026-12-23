/**
 * Client-side 9:16 WhatsApp Status Poster Generator (1080 x 1920 PNG)
 *
 * Uses HTML5 Canvas so downloads work instantly with zero server load.
 * Never throws a tainted-canvas error if a remote image fails CORS checks;
 * falls back cleanly to an editorial monogram plate.
 */

import { getOptimizedProductImageUrl } from "@/lib/media/cloudinary-core";

export type StatusPosterTheme = "obsidian" | "alabaster";

export interface StatusPosterProduct {
  name: string;
  brand?: string | null;
  category?: string | null;
  size?: string | null;
  shade?: string | null;
  finish?: string | null;
  concentration?: string | null;
  imageUrl?: string | null;
  sellingPrice: number;
  currency?: string | null;
}

function formatPosterPrice(amount: number, currency?: string | null): string {
  const prefix = !currency || currency === "GHS" ? "GH₵" : `${currency} `;
  const formatted = Number.isFinite(amount)
    ? amount.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "0.00";
  return `${prefix}${formatted}`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        // Append remaining words on final line and truncate with ellipsis if needed
        const rest = [current, ...words.slice(i + 1)].join(" ");
        let finalLine = rest;
        while (finalLine.length > 3 && ctx.measureText(finalLine).width > maxWidth) {
          finalLine = `${finalLine.slice(0, -2).trim()}…`;
        }
        lines.push(finalLine);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderWhatsAppStatusPoster(
  product: StatusPosterProduct,
  theme: StatusPosterTheme = "obsidian"
): Promise<{ blob: Blob; dataUrl: string }> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is not available in this browser.");
  }

  const isDark = theme === "obsidian";
  const bg = isDark ? "#080808" : "#FAF9F7";
  const cardBg = isDark ? "#141414" : "#FFFFFF";
  const fg = isDark ? "#FFFFFF" : "#0A0A0A";
  const muted = isDark ? "rgba(255,255,255,0.62)" : "rgba(10,10,10,0.58)";
  const border = isDark ? "rgba(255,255,255,0.18)" : "rgba(10,10,10,0.14)";
  const badgeBg = isDark ? "#FFFFFF" : "#0A0A0A";
  const badgeFg = isDark ? "#0A0A0A" : "#FFFFFF";

  // 1. Background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural border frame
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // 2. Brand header
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.font = "600 42px Georgia, 'Times New Roman', serif";
  ctx.fillText("AVENCIA LUXURY", W / 2, 162);

  ctx.fillStyle = muted;
  ctx.font = "500 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("A SCENT & BEAUTY EDIT  ·  ACCRA", W / 2, 206);

  // Category pill
  if (product.category?.trim()) {
    const label = product.category.trim().toUpperCase();
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const textW = ctx.measureText(label).width;
    const pillW = Math.min(W - 180, textW + 64);
    const pillH = 54;
    const pillX = (W - pillW) / 2;
    const pillY = 248;
    ctx.fillStyle = cardBg;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 27);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.fillText(label, W / 2, pillY + 35);
  }

  // 3. Large Product Image Plate
  const imgX = 110;
  const imgY = 340;
  const imgW = W - 220; // 860
  const imgH = 980;

  ctx.save();
  drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.clip();

  const optimizedUrl = product.imageUrl
    ? getOptimizedProductImageUrl(product.imageUrl, "detail") || product.imageUrl
    : null;
  const loadedImg = optimizedUrl ? await loadCorsImage(optimizedUrl) : null;

  if (loadedImg) {
    // Cover-crop cleanly inside the frame
    const imgRatio = loadedImg.naturalWidth / Math.max(1, loadedImg.naturalHeight);
    const frameRatio = imgW / imgH;
    let drawW = imgW;
    let drawH = imgH;
    let drawX = imgX;
    let drawY = imgY;

    if (imgRatio > frameRatio) {
      drawH = imgH;
      drawW = imgH * imgRatio;
      drawX = imgX - (drawW - imgW) / 2;
    } else {
      drawW = imgW;
      drawH = imgW / imgRatio;
      drawY = imgY - (drawH - imgH) / 2;
    }
    ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);
  } else {
    // Editorial monogram fallback
    ctx.fillStyle = isDark ? "#121212" : "#F2F0EC";
    ctx.fillRect(imgX, imgY, imgW, imgH);
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.strokeRect(imgX + 160, imgY + 200, imgW - 320, imgH - 400);

    const initials =
      product.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || "")
        .join("") || "AV";
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.font = "300 180px Georgia, 'Times New Roman', serif";
    ctx.fillText(initials, W / 2, imgY + imgH / 2 + 24);

    ctx.fillStyle = muted;
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      (product.size || product.category || "AVENCIA LUXURY").toUpperCase(),
      W / 2,
      imgY + imgH / 2 + 120
    );
  }
  ctx.restore();

  // Outer stroke around image frame
  drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4. Product Name
  ctx.textAlign = "center";
  ctx.fillStyle = fg;
  ctx.font = "500 66px Georgia, 'Times New Roman', serif";
  const nameLines = wrapLines(ctx, product.name, W - 180, 2);
  let cursorY = 1425;
  for (const line of nameLines) {
    ctx.fillText(line, W / 2, cursorY);
    cursorY += 76;
  }

  // 5. Subtitle (Brand · Shade · Finish · Size)
  const details = [
    product.brand?.trim(),
    product.shade?.trim(),
    product.finish?.trim(),
    product.size?.trim(),
    product.concentration?.trim(),
  ]
    .filter(Boolean)
    .join("  ·  ");

  if (details) {
    ctx.fillStyle = muted;
    ctx.font = "500 28px system-ui, -apple-system, sans-serif";
    const detailLines = wrapLines(ctx, details.toUpperCase(), W - 200, 1);
    for (const line of detailLines) {
      ctx.fillText(line, W / 2, cursorY + 8);
      cursorY += 42;
    }
  }

  // 6. Prominent Selling Price Badge
  const priceText = formatPosterPrice(product.sellingPrice, product.currency);
  ctx.font = "700 62px system-ui, -apple-system, sans-serif";
  const priceW = Math.min(W - 200, Math.max(420, ctx.measureText(priceText).width + 110));
  const priceH = 122;
  const priceX = (W - priceW) / 2;
  const priceY = Math.max(cursorY + 34, 1590);

  ctx.fillStyle = badgeBg;
  drawRoundedRect(ctx, priceX, priceY, priceW, priceH, 61);
  ctx.fill();

  ctx.fillStyle = badgeFg;
  ctx.textAlign = "center";
  ctx.fillText(priceText, W / 2, priceY + 82);

  // 7. Footer Call-to-Action
  ctx.fillStyle = muted;
  ctx.font = "600 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("ORDER ONLINE  ·  TAP LINK IN STATUS", W / 2, 1812);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not export poster PNG."))),
      "image/png"
    );
  });

  const dataUrl = canvas.toDataURL("image/png");
  return { blob, dataUrl };
}
