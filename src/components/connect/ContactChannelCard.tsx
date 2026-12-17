import { MessageCircle, Phone } from "lucide-react";
import React from "react";
import {
  buildTelHref,
  buildWhatsAppHref,
  normalizeGhanaPhone,
} from "@/lib/connect/contact";

export interface ContactChannelCardProps {
  label: string;
  localNumber: string;
  whatsappMessage: string;
}

export function ContactChannelCard({
  label,
  localNumber,
  whatsappMessage,
}: ContactChannelCardProps) {
  const { display } = normalizeGhanaPhone(localNumber);
  const waHref = buildWhatsAppHref(localNumber, whatsappMessage);
  const telHref = buildTelHref(localNumber);

  return (
    <div className="bg-white/[0.04] border border-white/20 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3 mb-3.5">
        <span
          className="text-[10px] font-medium uppercase tracking-[0.22em] text-neutral-400"
          style={{ fontFamily: "var(--font-geist-mono), monospace" }}
        >
          {label}
        </span>
        <span
          className="text-2xl font-medium tracking-wide tabular-nums text-white"
          style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
        >
          {display}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Message Avencia on WhatsApp at ${display}`}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-4 bg-white text-black text-[11px] font-medium uppercase tracking-[0.14em] transition-colors duration-150 hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          style={{ fontFamily: "var(--font-geist-mono), monospace" }}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>WhatsApp</span>
        </a>

        <a
          href={telHref}
          aria-label={`Call Avencia at ${display}`}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-4 bg-transparent border border-white/30 text-[11px] font-medium uppercase tracking-[0.14em] text-white transition-colors duration-150 hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          style={{ fontFamily: "var(--font-geist-mono), monospace" }}
        >
          <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Call</span>
        </a>
      </div>
    </div>
  );
}
