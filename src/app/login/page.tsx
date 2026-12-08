"use client";

import React, { useState, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Mail, ArrowRight, AlertCircle, ShieldCheck, CheckCircle2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMobile = searchParams.get("mobile") === "true";
  const returnUrl = searchParams.get("returnUrl");
  const isDeactivated = searchParams.get("deactivated") === "true";
  const isSessionRevoked = searchParams.get("session_revoked") === "true";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Sign in failed");
      }

      const user = data.user || data.data?.user;
      const role = user?.role;

      let destination = "/";
      if (role === "WORKER") {
        destination = "/mobile";
      } else if (
        returnUrl &&
        !returnUrl.startsWith("/api") &&
        returnUrl !== "/login" &&
        !returnUrl.startsWith("/login?")
      ) {
        destination = returnUrl;
      } else if (isMobile) {
        destination = "/mobile";
      } else {
        destination = "/";
      }

      // Full navigation guarantees cookies and server session headers are refreshed cleanly
      window.location.href = destination;
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden font-sans">
      {/* Subtle Monochrome Spotlight */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-white/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm sm:max-w-md relative z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-[#121215] border border-[#26262B] p-2 flex items-center justify-center mx-auto shadow-floating">
            <Image
              src="/logo/avencia-tile-dark.png"
              alt="Avencia"
              width={52}
              height={52}
              className="w-full h-full object-contain rounded-xl"
              priority
            />
          </div>
          <div>
            <div className="flex items-center justify-center">
              <Image
                src="/logo/avencia-lockup-light.png"
                alt="Avencia Perfumes"
                width={150}
                height={36}
                className="h-8 w-auto object-contain"
                priority
              />
            </div>
            <p className="text-[11px] text-zinc-400 font-medium tracking-wider uppercase mt-1.5">
              Business &amp; Sales Operating System
            </p>
          </div>
        </div>

        {/* Obsidian Noir Auth Card */}
        <div className="bg-[#121215] border border-[#26262B] rounded-2xl p-6 sm:p-8 shadow-floating space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-white">Sign In</h2>
            <p className="text-xs text-zinc-400">
              Enter your credentials to access the Avencia terminal
            </p>
          </div>

          {isDeactivated && (
            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <ShieldAlert className="w-4 h-4 flex-shrink-0" />
              <span>Your account has been deactivated by the administrator. Contact your manager if you believe this is an error.</span>
            </div>
          )}

          {isSessionRevoked && !isDeactivated && (
            <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <ShieldAlert className="w-4 h-4 flex-shrink-0" />
              <span>Your session has been terminated by the administrator. Please sign in again.</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-destructive/15 border border-destructive/30 text-red-300 text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" suppressHydrationWarning>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-zinc-400" />
                Email Address
              </label>
              <Input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@avencialuxury.com"
                className="bg-[#1A1A1F] border-[#26262B] text-white placeholder:text-zinc-500 focus:border-white text-sm h-11 rounded-xl"
                suppressHydrationWarning
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-zinc-400" />
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="bg-[#1A1A1F] border-[#26262B] text-white placeholder:text-zinc-500 focus:border-white text-sm h-11 rounded-xl"
                suppressHydrationWarning
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full bg-white hover:bg-zinc-200 text-[#09090B] font-bold h-11 text-sm border-0 rounded-full shadow-lg"
              isLoading={loading}
            >
              <span>Authenticate Session</span>
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </form>

          <div className="pt-3 border-t border-[#26262B] flex items-center justify-between text-[11px] text-zinc-500">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Role-Based Access
            </span>
            <span>Single-Business Engine</span>
          </div>
        </div>

        {/* Footer Note */}
        <p className="text-center text-[11px] text-zinc-500">
          Workers sign in via invite link sent by the owner.{" "}
          <Link href="/setup" className="text-zinc-300 hover:text-white underline">
            Owner setup
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#09090B] flex items-center justify-center text-zinc-300 text-xs">Loading Avencia Terminal...</div>}>
      <LoginForm />
    </Suspense>
  );
}
