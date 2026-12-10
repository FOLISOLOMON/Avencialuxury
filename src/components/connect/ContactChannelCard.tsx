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
    <div className="rounded-2xl bg-[#F3EBDD]/[0.06] border border-[#F3EBDD]/20 p-4 sm:p-5 backdrop-blur-sm">
      <div className="flex items-baseline justify-between gap-3 mb-3.5">
        <span className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#F3EBDD]/75">
          {label}
        </span>
        <span
          className="text-2xl font-medium tracking-wide tabular-nums text-[#F3EBDD]"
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
          className="inline-flex items-center justify-center gap-2 min-h-12 px-4 rounded-xl bg-[#F3EBDD]/12 border border-[#F3EBDD]/25 text-xs font-medium tracking-wide text-[#F3EBDD] transition-colors duration-150 hover:bg-[#F3EBDD]/20 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EBDD]"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>WhatsApp</span>
        </a>

        <a
          href={telHref}
          aria-label={`Call Avencia at ${display}`}
          className="inline-flex items-center justify-center gap-2 min-h-12 px-4 rounded-xl bg-transparent border border-[#F3EBDD]/25 text-xs font-medium tracking-wide text-[#F3EBDD] transition-colors duration-150 hover:bg-[#F3EBDD]/12 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EBDD]"
        >
          <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Call</span>
        </a>
      </div>
    </div>
  );
}
