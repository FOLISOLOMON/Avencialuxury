import { ImageResponse } from "next/og";
import { getStorefrontProductBySlugOrId } from "@/lib/storefront/catalog";
import { formatCurrency } from "@/lib/utils";
import { getOptimizedProductImageUrl } from "@/lib/media/cloudinary-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const product = await getStorefrontProductBySlugOrId(slug);
    if (!product) {
      return new Response("Not found", { status: 404 });
    }

    const priceText = formatCurrency(product.sellingPrice, product.currency);
    const metaLine = [
      product.brand,
      product.category,
      product.shade,
      product.finish,
      product.size,
    ]
      .filter(Boolean)
      .join(" · ");

    const { searchParams } = new URL(request.url);
    const includePhoto = searchParams.get("card") === "1" || Boolean(product.imageUrl);
    const photoUrl =
      includePhoto && product.imageUrl
        ? getOptimizedProductImageUrl(product.imageUrl, "card")
        : null;

    return new ImageResponse(
      (
        <div
          style={{
            width: "1200px",
            height: "630px",
            backgroundColor: "#080808",
            color: "#FFFFFF",
            display: "flex",
            padding: "48px",
            border: "2px solid rgba(255,255,255,0.18)",
            fontFamily: "sans-serif",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              height: "100%",
              width: photoUrl ? "620px" : "100%",
              paddingRight: photoUrl ? "36px" : "0",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div
                style={{
                  fontSize: "20px",
                  letterSpacing: "0.28em",
                  color: "rgba(255,255,255,0.6)",
                  textTransform: "uppercase",
                }}
              >
                AVENCIA LUXURY
              </div>
              {product.category ? (
                <div
                  style={{
                    display: "flex",
                    alignSelf: "flex-start",
                    marginTop: "6px",
                    padding: "8px 18px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.28)",
                    fontSize: "18px",
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: "#FFFFFF",
                  }}
                >
                  {product.category}
                </div>
              ) : null}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div
                style={{
                  fontSize: product.name.length > 30 ? "46px" : "58px",
                  fontWeight: 600,
                  lineHeight: 1.08,
                  color: "#FFFFFF",
                }}
              >
                {product.name}
              </div>
              {metaLine ? (
                <div
                  style={{
                    fontSize: "24px",
                    color: "rgba(255,255,255,0.68)",
                  }}
                >
                  {metaLine}
                </div>
              ) : null}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div
                style={{
                  display: "flex",
                  backgroundColor: "#FFFFFF",
                  color: "#080808",
                  padding: "14px 34px",
                  borderRadius: "999px",
                  fontSize: "38px",
                  fontWeight: 700,
                }}
              >
                {priceText}
              </div>
              {!photoUrl ? (
                <div
                  style={{
                    fontSize: "20px",
                    letterSpacing: "0.2em",
                    color: "rgba(255,255,255,0.5)",
                    textTransform: "uppercase",
                  }}
                >
                  ACCRA · GHANA
                </div>
              ) : null}
            </div>
          </div>

          {photoUrl ? (
            <div
              style={{
                width: "440px",
                height: "530px",
                borderRadius: "20px",
                overflow: "hidden",
                border: "1px solid rgba(255,255,255,0.22)",
                backgroundColor: "#141414",
                display: "flex",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photoUrl}
                alt={product.name}
                width={440}
                height={530}
                style={{ width: "440px", height: "530px", objectFit: "cover" }}
              />
            </div>
          ) : null}
        </div>
      ),
      {
        width: 1200,
        height: 630,
      }
    );
  } catch (err) {
    console.error("OG image generation error:", err);
    return new Response("Failed to generate image", { status: 500 });
  }
}
