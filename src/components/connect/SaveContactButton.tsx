import { Download, UserPlus } from "lucide-react";
import React from "react";

export function SaveContactButton() {
  return (
    <a
      href="/connect/vcard"
      download="Avencia.vcf"
      className="group flex items-center justify-between w-full min-h-[54px] px-5 py-3.5 rounded-2xl bg-[#F3EBDD] text-[#451E2D] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45)] transition-all duration-200 hover:bg-[#F3EBDD]/95 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EBDD]"
      aria-label="Save Avencia contact card (.vcf) to your device"
    >
      <span className="flex items-center gap-3.5">
        <span className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#451E2D]/10 text-[#451E2D]">
          <UserPlus className="w-4 h-4" aria-hidden="true" />
        </span>
        <span className="flex flex-col text-left">
          <span className="text-sm font-semibold tracking-wide">
            Save Contact
          </span>
          <span className="text-[11px] font-medium text-[#451E2D]/75">
            Add Avencia to your phone book
          </span>
        </span>
      </span>

      <Download
        className="w-4 h-4 text-[#451E2D]/75 transition-transform duration-200 group-hover:translate-y-0.5"
        aria-hidden="true"
      />
    </a>
  );
}
