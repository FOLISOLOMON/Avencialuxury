import { ArrowUpRight, BookOpen, Instagram } from "lucide-react";
import React from "react";

export interface DiscoveryLinksProps {
  instagramUrl: string | null;
  catalogueUrl: string | null;
}

export function DiscoveryLinks({
  instagramUrl,
  catalogueUrl,
}: DiscoveryLinksProps) {
  if (!instagramUrl && !catalogueUrl) {
    return null;
  }

  return (
    <section aria-label="Brand channels" className="space-y-3">
      <h2 className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#F3EBDD]/75 text-center">
        Explore Avencia
      </h2>

      <div className="space-y-2.5">
        {instagramUrl && (
          <a
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between w-full min-h-12 px-4 py-3 rounded-2xl bg-[#F3EBDD]/[0.06] border border-[#F3EBDD]/20 text-sm font-medium text-[#F3EBDD] transition-colors duration-150 hover:bg-[#F3EBDD]/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EBDD]"
          >
            <span className="flex items-center gap-3">
              <Instagram className="w-4 h-4 text-[#F3EBDD]/85" aria-hidden="true" />
              <span>Instagram</span>
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#F3EBDD]/70" aria-hidden="true" />
          </a>
        )}

        {catalogueUrl && (
          <a
            href={catalogueUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between w-full min-h-12 px-4 py-3 rounded-2xl bg-[#F3EBDD]/[0.06] border border-[#F3EBDD]/20 text-sm font-medium text-[#F3EBDD] transition-colors duration-150 hover:bg-[#F3EBDD]/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EBDD]"
          >
            <span className="flex items-center gap-3">
              <BookOpen className="w-4 h-4 text-[#F3EBDD]/85" aria-hidden="true" />
              <span>Fragrance Catalogue</span>
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#F3EBDD]/70" aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  );
}
