import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond } from "next/font/google";
import React from "react";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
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
      className={`${cormorant.variable} min-h-[100dvh] bg-black text-white antialiased selection:bg-white selection:text-black`}
      style={{
        fontFamily:
          "var(--font-geist-sans), -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      {children}
    </div>
  );
}
