import Link from "next/link";
import { ArrowUpRight, BookOpen, Instagram, Store } from "lucide-react";
import React from "react";

export interface DiscoveryLinksProps {
  instagramUrl: string | null;
  catalogueUrl: string | null;
}

export function DiscoveryLinks({
  instagramUrl,
  catalogueUrl,
}: DiscoveryLinksProps) {
  return (
    <section aria-label="Brand channels" className="space-y-3">
      <h2
        className="text-[10px] font-medium uppercase tracking-[0.26em] text-neutral-400 text-center"
        style={{ fontFamily: "var(--font-geist-mono), monospace" }}
      >
        Explore Avencia
      </h2>

      <div className="space-y-2.5">
        <Link
          href="/store"
          className="flex items-center justify-between w-full min-h-12 px-4 py-3 bg-white/[0.04] border border-white/25 text-xs uppercase tracking-[0.16em] text-white transition-colors duration-150 hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          style={{ fontFamily: "var(--font-geist-mono), monospace" }}
        >
          <span className="flex items-center gap-3">
            <Store className="w-4 h-4" aria-hidden="true" />
            <span>Visit Online Boutique</span>
          </span>
          <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
        </Link>

        {instagramUrl && (
          <a
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between w-full min-h-12 px-4 py-3 bg-white/[0.04] border border-white/20 text-xs uppercase tracking-[0.16em] text-white transition-colors duration-150 hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            style={{ fontFamily: "var(--font-geist-mono), monospace" }}
          >
            <span className="flex items-center gap-3">
              <Instagram className="w-4 h-4" aria-hidden="true" />
              <span>Instagram</span>
            </span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </a>
        )}

        {catalogueUrl && (
          <a
            href={catalogueUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between w-full min-h-12 px-4 py-3 bg-white/[0.04] border border-white/20 text-xs uppercase tracking-[0.16em] text-white transition-colors duration-150 hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            style={{ fontFamily: "var(--font-geist-mono), monospace" }}
          >
            <span className="flex items-center gap-3">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              <span>Fragrance Catalogue</span>
            </span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  );
}
