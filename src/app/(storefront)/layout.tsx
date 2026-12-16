import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Montserrat } from "next/font/google";
import React from "react";
import { StorefrontCartProvider } from "@/components/storefront/StorefrontCartProvider";
import { StorefrontHeader } from "@/components/storefront/StorefrontHeader";
import { StorefrontFooter } from "@/components/storefront/StorefrontFooter";
import { CartDrawer } from "@/components/storefront/CartDrawer";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-montserrat",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#451E2D",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL("https://avencialuxury.vercel.app"),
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

export default function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <StorefrontCartProvider>
      <div
        className={`${cormorant.variable} ${montserrat.variable} min-h-screen flex flex-col bg-[#F3EBDD] text-[#2A111B] antialiased selection:bg-[#451E2D] selection:text-[#F3EBDD]`}
        style={{ fontFamily: "var(--font-montserrat), sans-serif" }}
      >
        <StorefrontHeader />
        <main className="flex-1">{children}</main>
        <StorefrontFooter />
        <CartDrawer />
      </div>
    </StorefrontCartProvider>
  );
}
