import { Download, UserPlus } from "lucide-react";
import React from "react";

export function SaveContactButton() {
  return (
    <a
      href="/connect/vcard"
      download="Avencia.vcf"
      className="group flex items-center justify-between w-full min-h-[56px] px-5 py-3.5 bg-white text-black border border-white transition-all duration-200 hover:bg-neutral-200 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      aria-label="Save Avencia contact card (.vcf) to your device"
    >
      <span className="flex items-center gap-3.5">
        <span className="flex items-center justify-center w-9 h-9 bg-black text-white">
          <UserPlus className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="flex flex-col text-left">
          <span
            className="text-xs font-semibold uppercase tracking-[0.18em]"
            style={{ fontFamily: "var(--font-geist-mono), monospace" }}
          >
            Save Contact
          </span>
          <span className="text-[11px] text-neutral-600">
            Add Avencia to your phone book
          </span>
        </span>
      </span>

      <Download
        className="w-4 h-4 text-black transition-transform duration-200 group-hover:translate-y-0.5"
        aria-hidden="true"
      />
    </a>
  );
}
