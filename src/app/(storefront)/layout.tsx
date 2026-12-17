import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond } from "next/font/google";
import React from "react";
import "./storefront.css";
import { StorefrontCartProvider } from "@/components/storefront/StorefrontCartProvider";
import { StorefrontMotionProvider } from "@/components/storefront/motion/StorefrontMotionProvider";
import { StorefrontHeader } from "@/components/storefront/StorefrontHeader";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import { CartDrawer } from "@/components/storefront/CartDrawer";
import { getCachedPublicMarketingForRequest } from "@/lib/marketing/service";
import { getStorefrontBaseUrl } from "@/lib/storefront/urls";

export const dynamic = "force-dynamic";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(getStorefrontBaseUrl()),
  title: {
    default: "Avencia Luxury | A Scent Worth Remembering.",
    template: "%s | Avencia Luxury",
  },
  description:
    "Discover curated luxury fragrances from Avencia. Browse genuine in-stock perfumes, explore your signature scent, and submit an order request or connect directly via WhatsApp.",
  openGraph: {
    title: "Avencia Luxury | A Scent Worth Remembering.",
    description:
      "Curated luxury fragrances in Ghana. Browse available perfumes, discover your scent profile, and order with personal confirmation.",
    type: "website",
    images: [{ url: "/logo/avencia-tile-dark.png", width: 3000, height: 3000 }],
  },
};

export default async function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const marketing = await getCachedPublicMarketingForRequest().catch(() => ({
    announcement: null,
    homepageBanner: null,
  }));

  return (
    <StorefrontCartProvider>
      <StorefrontMotionProvider>
        <div
          className={`${cormorant.variable} sf-root sf-sans min-h-screen flex flex-col bg-white text-black antialiased selection:bg-black selection:text-white`}
        >
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:bg-black focus:text-white focus:border focus:border-white sf-mono text-[11px] uppercase tracking-[0.2em]"
          >
            Skip to main content
          </a>
          <StorefrontHeader announcement={marketing.announcement} />
          <main id="main-content" className="flex-1">{children}</main>
          <StorefrontFooter />
          <CartDrawer />
        </div>
      </StorefrontMotionProvider>
    </StorefrontCartProvider>
  );
}
