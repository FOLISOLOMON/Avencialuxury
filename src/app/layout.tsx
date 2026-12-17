import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ClientProviders } from "@/components/providers/ClientProviders";
import { ServiceWorkerRegister } from "@/components/providers/ServiceWorkerRegister";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#09090B" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  title: "Avencia | Business Management & Sales Operating System",
  description: "Lightweight perfume business operating system",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Avencia",
  },
  icons: {
    icon: "/pwa-icon-192.png?v=6",
    shortcut: "/favicon.ico?v=6",
    apple: "/apple-icon.png?v=6",
  },
};

const themeScript = `(function() {
  try {
    var theme = localStorage.getItem('avencia_theme');
    var supportDarkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (!theme || theme === 'dark' || (theme === 'system' && supportDarkMode)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans min-h-screen bg-background text-foreground antialiased">
        <ClientProviders>
          <ServiceWorkerRegister />
          {children}
        </ClientProviders>
      </body>
    </html>
  );
}


