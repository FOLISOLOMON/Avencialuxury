"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function ServiceWorkerRegister() {
  const pathname = usePathname();
  const isPublicConnectRoute =
    pathname === "/connect" || Boolean(pathname?.startsWith("/connect/"));

  useEffect(() => {
    if (isPublicConnectRoute) return;

    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          // Log registration
          if (process.env.NODE_ENV !== "production") {
            console.log("[Avencia SW] Service Worker active, scope:", reg.scope);
          }
        })
        .catch((err) => {
          console.warn("[Avencia SW] Service Worker registration failed:", err);
        });
    }
  }, [isPublicConnectRoute]);

  return null;
}
