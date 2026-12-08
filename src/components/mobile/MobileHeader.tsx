"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { SyncStatusBadge } from "./SyncStatusBadge";
import { Menu, Laptop } from "lucide-react";

interface MobileHeaderProps {
  title?: string;
  subtitle?: string;
}

export function MobileHeader({ title, subtitle }: MobileHeaderProps) {
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const role = json?.user?.role || json?.data?.user?.role;
        if (role === "OWNER") {
          setIsOwner(true);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <header className="sticky top-0 z-30 w-full bg-[#451E2D] text-[#F3EBDD] border-b border-[#5A2A3D] px-4 py-2.5 shadow-sm transition-colors">
      <div className="flex items-center justify-between max-w-md mx-auto w-full">
        {/* Brand Logo & Name */}
        <Link href="/mobile" className="flex items-center gap-2.5 active:opacity-80 transition-opacity">
          <div className="relative w-8 h-8 rounded-xl overflow-hidden border border-[#B69A65]/40 flex items-center justify-center bg-[#2F131E] p-1">
            <Image
              src="/logo/avencia-mark-ivory.png"
              alt="Avencia"
              width={24}
              height={24}
              className="object-contain w-full h-full"
              priority
            />
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight text-[#F3EBDD] flex items-center gap-1.5">
              Avencia <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-[#B69A65]/20 text-[#B69A65]">Mobile</span>
            </span>
            {subtitle && (
              <p className="text-[10px] text-[#F3EBDD]/65 leading-none">{subtitle}</p>
            )}
          </div>
        </Link>

        {/* Right Action: Sync Badge & More */}
        <div className="flex items-center gap-2">
          {isOwner && (
            <Link
              href="/"
              className="h-8 px-2.5 rounded-full bg-[#B69A65] hover:bg-[#C3A876] text-[#2F131E] flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95"
              title="Switch to Avencia OP Desktop Dashboard"
            >
              <Laptop className="w-3.5 h-3.5" />
              <span>OP</span>
            </Link>
          )}
          <SyncStatusBadge />
          <Link
            href="/mobile/more"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#F3EBDD]/80 hover:text-[#F3EBDD] hover:bg-[#5A2A3D] active:scale-95 transition-all"
            aria-label="More options"
          >
            <Menu className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}
