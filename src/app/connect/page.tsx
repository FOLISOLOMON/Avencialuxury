import Image from "next/image";
import React from "react";
import { ConnectHero } from "@/components/connect/ConnectHero";
import { ContactChannelCard } from "@/components/connect/ContactChannelCard";
import { DiscoveryLinks } from "@/components/connect/DiscoveryLinks";
import { SaveContactButton } from "@/components/connect/SaveContactButton";
import { AVENCIA_CONNECT_CONFIG } from "@/lib/connect/config";
import { getConfiguredDiscoveryLinks } from "@/lib/connect/contact";

export default function ConnectPage() {
  const { instagramUrl, catalogueUrl } = getConfiguredDiscoveryLinks();

  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden bg-[#451E2D] text-[#F3EBDD] flex flex-col justify-center">
      {/* Subtle Luxury Fragrance-House Ambient Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 0%, rgba(243, 235, 221, 0.11) 0%, rgba(69, 30, 45, 0) 58%), radial-gradient(circle at 50% 100%, rgba(24, 9, 15, 0.55) 0%, rgba(69, 30, 45, 0) 60%)",
        }}
      />

      <div className="relative z-10 w-full max-w-[440px] mx-auto px-5 py-10 sm:py-14 pt-safe pb-safe flex flex-col gap-7">
        {/* Editorial Luxury Frame */}
        <div className="rounded-[28px] border border-[#F3EBDD]/15 bg-[#361622]/45 px-5 py-8 sm:px-7 sm:py-9 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.5)] backdrop-blur-md">
          <ConnectHero />

          <main className="space-y-6">
            <SaveContactButton />

            <section aria-label="Direct Contact" className="space-y-3">
              <h2 className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#F3EBDD]/75 text-center">
                Direct Contact
              </h2>

              <div className="space-y-3">
                {AVENCIA_CONNECT_CONFIG.phoneLines.map((line) => (
                  <ContactChannelCard
                    key={line.id}
                    label={line.label}
                    localNumber={line.localNumber}
                    whatsappMessage={AVENCIA_CONNECT_CONFIG.defaultWhatsAppMessage}
                  />
                ))}
              </div>
            </section>

            <DiscoveryLinks
              instagramUrl={instagramUrl}
              catalogueUrl={catalogueUrl}
            />
          </main>
        </div>

        <footer className="flex flex-col items-center justify-center gap-2.5 pb-2 text-center">
          <Image
            src="/logo/avencia-mark-light.png"
            alt=""
            width={778}
            height={1049}
            aria-hidden="true"
            className="w-4 h-auto opacity-65 select-none"
          />
          <p className="text-[10px] uppercase tracking-[0.28em] text-[#F3EBDD]/65">
            {AVENCIA_CONNECT_CONFIG.brandName} · {AVENCIA_CONNECT_CONFIG.category}
          </p>
        </footer>
      </div>
    </div>
  );
}
