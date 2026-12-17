import Image from "next/image";
import React from "react";
import { ConnectHero } from "@/components/connect/ConnectHero";
import { ContactChannelCard } from "@/components/connect/ContactChannelCard";
import { DiscoveryLinks } from "@/components/connect/DiscoveryLinks";
import { SaveContactButton } from "@/components/connect/SaveContactButton";
import { ConnectMotionWrapper } from "@/components/connect/ConnectMotionWrapper";
import { ScentMistCanvas } from "@/components/storefront/motion/ScentMistCanvas";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { getConfiguredDiscoveryLinks } from "@/lib/connect/contact";

export default function ConnectPage() {
  const { instagramUrl, catalogueUrl } = getConfiguredDiscoveryLinks();

  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden bg-black text-white flex flex-col justify-center">
      {/* Subtle Monochrome Studio Spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.08) 0%, rgba(0, 0, 0, 0) 58%)",
        }}
      />
      <ScentMistCanvas density={16} className="absolute inset-0 z-[1]" />

      <div className="relative z-10 w-full max-w-[440px] mx-auto px-5 py-10 sm:py-14 pt-safe pb-safe flex flex-col gap-7">
        <ConnectMotionWrapper>
          {/* Obsidian Architectural Frame */}
          <div className="border border-white/20 bg-[#0A0A0A] px-5 py-8 sm:px-7 sm:py-9 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)]">
            <div data-connect-stagger>
              <ConnectHero />
            </div>

            <main className="space-y-6">
              <div data-connect-stagger>
                <SaveContactButton />
              </div>

              <section
                aria-label="Direct Contact"
                data-connect-stagger
                className="space-y-3"
              >
                <h2
                  className="text-[10px] font-medium uppercase tracking-[0.26em] text-neutral-400 text-center"
                  style={{ fontFamily: "var(--font-geist-mono), monospace" }}
                >
                  Direct Contact
                </h2>

                <div className="space-y-3">
                  {AVENCIA_CONNECT_CONFIG.phoneLines.map((line) => (
                    <ContactChannelCard
                      key={line.id}
                      label={line.label}
                      localNumber={line.localNumber}
                      whatsappMessage={
                        AVENCIA_CONNECT_CONFIG.defaultWhatsAppMessage
                      }
                    />
                  ))}
                </div>
              </section>

              <div data-connect-stagger>
                <DiscoveryLinks
                  instagramUrl={instagramUrl}
                  catalogueUrl={catalogueUrl}
                />
              </div>
            </main>
          </div>
        </ConnectMotionWrapper>

        <footer className="flex flex-col items-center justify-center gap-2.5 pb-2 text-center">
          <Image
            src="/logo/avencia-mark-dark.png"
            alt=""
            width={778}
            height={1049}
            aria-hidden="true"
            className="w-4 h-auto opacity-75 select-none brightness-0 invert"
          />
          <p
            className="text-[10px] uppercase tracking-[0.28em] text-neutral-500"
            style={{ fontFamily: "var(--font-geist-mono), monospace" }}
          >
            {AVENCIA_CONNECT_CONFIG.brandName} ·{" "}
            {AVENCIA_CONNECT_CONFIG.category}
          </p>
        </footer>
      </div>
    </div>
  );
}
