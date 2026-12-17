import type { MetadataRoute } from "next";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getStorefrontBaseUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/store",
          "/shop",
          "/collections",
          "/fragrance-finder",
          "/contact",
          "/about",
          "/shipping-returns",
          "/faq",
          "/privacy",
          "/terms",
        ],
        disallow: [
          "/api/",
          "/dashboard",
          "/pos",
          "/sales",
          "/products",
          "/inventory",
          "/customers",
          "/online-orders",
          "/expenses",
          "/marketing",
          "/reports",
          "/settings",
          "/mobile",
          "/login",
          "/cart",
          "/checkout",
          "/account",
          "/order-confirmation",
          "/order-status",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
