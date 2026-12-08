"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ShoppingBag, Package, Boxes } from "lucide-react";

export function MobileNav() {
  const pathname = usePathname();

  const primaryItems = [
    { name: "Dashboard", href: "/", icon: LayoutDashboard },
    { name: "Sales", href: "/sales", icon: ShoppingBag },
    { name: "Products", href: "/products", icon: Package },
    { name: "Inventory", href: "/inventory", icon: Boxes },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#451E2D]/95 backdrop-blur-md border-t border-white/10 px-2 py-1.5 font-sans">
      <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
        {primaryItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={(e) => {
                if (isActive) e.preventDefault();
              }}
              className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[11px] font-bold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B69A65] ${
                isActive
                  ? "text-[#F3EBDD] bg-[#5A2A3D] font-extrabold shadow-xs"
                  : "text-[#F3EBDD]/65 hover:text-[#F3EBDD]"
              }`}
            >
              <Icon className={`w-5 h-5 mb-0.5 ${isActive ? "text-[#B69A65]" : "text-[#F3EBDD]/65"}`} />
              <span className="truncate">{item.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
