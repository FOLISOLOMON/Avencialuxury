import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Montserrat } from "next/font/google";
import React from "react";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});

const montserrat = Montserrat({
  subsets: ["latin"],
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
  title: "Avencia | A Scent Worth Remembering.",
  description:
    "Avencia Luxury Fragrances — Connect directly via WhatsApp, phone, or save our digital contact card.",
  openGraph: {
    title: "Avencia | A Scent Worth Remembering.",
    description:
      "Avencia Luxury Fragrances — Connect directly via WhatsApp, phone, or save our digital contact card.",
    type: "website",
    images: [
      {
        url: "/logo/avencia-tile-dark.png",
        width: 3000,
        height: 3000,
        alt: "Avencia Luxury Fragrances",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Avencia | A Scent Worth Remembering.",
    description:
      "Avencia Luxury Fragrances — Connect directly via WhatsApp, phone, or save our digital contact card.",
    images: ["/logo/avencia-tile-dark.png"],
  },
};

export default function ConnectLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div
      className={`${cormorant.variable} ${montserrat.variable} min-h-[100dvh] bg-[#451E2D] text-[#F3EBDD] antialiased selection:bg-[#F3EBDD]/20 selection:text-[#F3EBDD]`}
      style={{ fontFamily: "var(--font-montserrat), sans-serif" }}
    >
      {children}
    </div>
  );
}
