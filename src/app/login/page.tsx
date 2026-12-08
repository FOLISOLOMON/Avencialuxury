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
    <div className="min-h-screen bg-[#451E2D] text-[#F3EBDD] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden font-sans">
      {/* Subtle Champagne Glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-[#B69A65]/15 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm sm:max-w-md relative z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-[#2F131E] border border-[#B69A65]/35 p-2 flex items-center justify-center mx-auto shadow-xl">
            <Image
              src="/logo/avencia-tile-bordeaux.png"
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
                src="/logo/avencia-lockup-ivory.png"
                alt="Avencia Perfumes"
                width={150}
                height={36}
                className="h-8 w-auto object-contain"
                priority
              />
            </div>
            <p className="text-[11px] text-[#D8C49B] font-medium tracking-wider uppercase mt-1.5">
              Business &amp; Sales Operating System
            </p>
          </div>
        </div>

        {/* Crisp Ivory Login Card */}
        <div className="bg-[#FAF7F2] text-[#2F131E] border border-[#E6DFD3] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#2F131E]">Sign In</h2>
            <p className="text-xs text-[#6B575E]">
              Enter your credentials to access the Avencia terminal
            </p>
          </div>

          {isDeactivated && (
            <div className="p-3.5 rounded-xl bg-[#EFE2DF] border border-[#B78A83]/50 text-[#451E2D] text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <ShieldAlert className="w-4 h-4 flex-shrink-0 text-[#451E2D]" />
              <span>Your account has been deactivated by the administrator. Contact your manager if you believe this is an error.</span>
            </div>
          )}

          {isSessionRevoked && !isDeactivated && (
            <div className="p-3.5 rounded-xl bg-[#F3EBDD] border border-[#B69A65]/40 text-[#451E2D] text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <ShieldAlert className="w-4 h-4 flex-shrink-0 text-[#7A6234]" />
              <span>Your session has been terminated by the administrator. Please sign in again.</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" suppressHydrationWarning>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#B69A65]" />
                Email Address
              </label>
              <Input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@avencialuxury.com"
                className="bg-white border-[#E6DFD3] text-[#2F131E] placeholder:text-[#8E7B82] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                suppressHydrationWarning
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#B69A65]" />
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-[#7A6234] hover:text-[#451E2D] font-medium transition-colors"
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
                className="bg-white border-[#E6DFD3] text-[#2F131E] placeholder:text-[#8E7B82] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                suppressHydrationWarning
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full bg-[#451E2D] hover:bg-[#5A2A3D] text-[#F3EBDD] font-bold h-11 text-sm border-0 rounded-full shadow-lg"
              isLoading={loading}
            >
              <span>Authenticate Session</span>
              <ArrowRight className="w-4 h-4 ml-2 text-[#B69A65]" />
            </Button>
          </form>

          <div className="pt-3 border-t border-[#E6DFD3] flex items-center justify-between text-[11px] text-[#6B575E]">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Role-Based Access
            </span>
            <span>Single-Business Engine</span>
          </div>
        </div>

        {/* Footer Note */}
        <p className="text-center text-[11px] text-[#F3EBDD]/70">
          Workers sign in via invite link sent by the owner.{" "}
          <Link href="/setup" className="text-[#D8C49B] hover:text-[#F3EBDD] underline">
            Owner setup
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#451E2D] flex items-center justify-center text-[#D8C49B] text-xs">Loading Avencia Terminal...</div>}>
      <LoginForm />
    </Suspense>
  );
}
