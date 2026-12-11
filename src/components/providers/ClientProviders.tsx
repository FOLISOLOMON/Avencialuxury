"use client";

import React from "react";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { SessionMonitor } from "./SessionMonitor";
import { LiveSyncProvider } from "./LiveSyncProvider";
import { QuickPriceProvider } from "@/components/quick-price/QuickPriceProvider";

export function ClientProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <SessionMonitor />
        <LiveSyncProvider />
        <QuickPriceProvider>{children}</QuickPriceProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default ClientProviders;
