"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, ShoppingBag, User, X, Search } from "lucide-react";
import { useStorefrontCart } from "./StorefrontCartProvider";

const NAV_LINKS = [
  { href: "/store", label: "Maison" },
  { href: "/shop", label: "Shop" },
  { href: "/collections", label: "Collections" },
  { href: "/fragrance-finder", label: "Fragrance Finder" },
  { href: "/order-status", label: "Track Order" },
  { href: "/contact", label: "Concierge" },
];

export function StorefrontHeader() {
  const pathname = usePathname();
  const { totalItems, openDrawer } = useStorefrontCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[#451E2D]/12 bg-[#F3EBDD]/95 backdrop-blur-md">
      {/* Subtle Top Tagline Strip */}
      <div className="bg-[#451E2D] text-[#F3EBDD] text-[10px] tracking-[0.26em] uppercase py-1.5 px-4 text-center">
        Avencia Luxury · A Scent Worth Remembering.
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Mobile Menu Trigger */}
        <div className="flex items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            className="p-2 -ml-2 text-[#451E2D] hover:bg-[#451E2D]/8 rounded-full transition-colors"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Brand Lockup */}
        <Link href="/store" className="flex items-center gap-2.5 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo/avencia-lockup-dark.png"
            alt="Avencia Luxury"
            className="h-7 sm:h-8 w-auto object-contain"
          />
        </Link>

        {/* Desktop Navigation */}
        <nav aria-label="Storefront navigation" className="hidden lg:flex items-center gap-7">
          {NAV_LINKS.map((link) => {
            const active =
              pathname === link.href ||
              (link.href !== "/store" && pathname?.startsWith(`${link.href}/`));
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`text-xs uppercase tracking-[0.18em] transition-colors pb-1 border-b ${
                  active
                    ? "text-[#451E2D] border-[#451E2D] font-semibold"
                    : "text-[#451E2D]/70 border-transparent hover:text-[#451E2D]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right Actions: Search, Account, Bag */}
        <div className="flex items-center gap-1.5 sm:gap-3">
          <Link
            href="/shop"
            aria-label="Search perfumes"
            className="p-2 text-[#451E2D]/80 hover:text-[#451E2D] hover:bg-[#451E2D]/8 rounded-full transition-colors hidden sm:inline-flex"
          >
            <Search className="w-4 h-4" />
          </Link>

          <Link
            href="/account"
            aria-label="Customer account"
            className="p-2 text-[#451E2D]/80 hover:text-[#451E2D] hover:bg-[#451E2D]/8 rounded-full transition-colors"
          >
            <User className="w-4 h-4" />
          </Link>

          <button
            type="button"
            onClick={openDrawer}
            aria-label={`Open shopping bag (${totalItems} items)`}
            className="relative inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-[#451E2D]/25 bg-[#451E2D] text-[#F3EBDD] hover:bg-[#341521] transition-colors text-xs tracking-[0.14em] uppercase"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bag</span>
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#F3EBDD] text-[#451E2D] text-[10px] font-semibold">
              {totalItems}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[#451E2D]/12 bg-[#F3EBDD] px-4 py-4 space-y-1">
          {NAV_LINKS.map((link) => {
            const active =
              pathname === link.href ||
              (link.href !== "/store" && pathname?.startsWith(`${link.href}/`));
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`block px-3 py-2.5 rounded-lg text-xs uppercase tracking-[0.18em] ${
                  active
                    ? "bg-[#451E2D] text-[#F3EBDD] font-semibold"
                    : "text-[#451E2D]/85 hover:bg-[#451E2D]/8"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          <Link
            href="/account"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2.5 rounded-lg text-xs uppercase tracking-[0.18em] text-[#451E2D]/85 hover:bg-[#451E2D]/8"
          >
            My Account
          </Link>
        </div>
      )}
    </header>
  );
}
