"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crown, Mail, Lock, User, CheckCircle2, AlertCircle, ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function SetupPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [setupAvailable, setSetupAvailable] = useState<boolean | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    async function checkSetup() {
      try {
        const res = await fetch("/api/auth/setup");
        const json = await res.json();
        setSetupAvailable(json.setupAvailable);
      } catch (e) {
        setSetupAvailable(false);
      } finally {
        setChecking(false);
      }
    }
    checkSetup();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          setupSecret: setupSecret.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Setup failed");
      }

      setSuccess(true);
      setTimeout(() => {
        router.push("/");
      }, 2000);
    } catch (err: any) {
      setError(err.message || "An error occurred during owner initialization.");
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#451E2D] flex items-center justify-center text-[#D8C49B] text-xs">
        Checking System Authorization Status...
      </div>
    );
  }

  if (setupAvailable === false) {
    return (
      <div className="min-h-screen bg-[#451E2D] text-[#F3EBDD] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden font-sans">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-[#B69A65]/15 rounded-full blur-3xl pointer-events-none" />
        <div className="w-full max-w-sm sm:max-w-md relative z-10 space-y-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#2F131E] border border-[#B69A65]/35 p-2 flex items-center justify-center mx-auto shadow-xl">
            <Image
              src="/logo/avencia-tile-bordeaux.png"
              alt="Avencia"
              width={52}
              height={52}
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div className="bg-[#FAF7F2] text-[#2F131E] border border-[#E6DFD3] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-700 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-[#2F131E]">Owner Setup Completed</h2>
            <p className="text-xs text-[#6B575E] leading-relaxed">
              The Avencia business owner account is already initialized and secured. Initial setup is locked against duplicate claims.
            </p>
            <div className="pt-2">
              <Link href="/login">
                <Button variant="primary" size="md" className="w-full bg-[#451E2D] hover:bg-[#5A2A3D] text-[#F3EBDD] rounded-full font-bold">
                  Proceed to Sign In
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#451E2D] text-[#F3EBDD] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden font-sans">
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-[#B69A65]/15 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm sm:max-w-md relative z-10 space-y-6">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-[#2F131E] border border-[#B69A65]/35 p-2.5 flex items-center justify-center mx-auto shadow-xl">
            <Crown className="w-8 h-8 text-[#B69A65]" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#F3EBDD]">
              Initial Owner Setup
            </h1>
            <p className="text-[11px] text-[#D8C49B] font-medium tracking-wider uppercase mt-1">
              One-Time Business Administrator Provisioning
            </p>
          </div>
        </div>

        <div className="bg-[#FAF7F2] text-[#2F131E] border border-[#E6DFD3] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
          {success ? (
            <div className="text-center py-6 space-y-3 animate-in fade-in">
              <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-[#2F131E]">Owner Account Initialized!</h2>
              <p className="text-xs text-[#6B575E]">
                Logged in as Business Owner. Redirecting to Management Dashboard...
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-[#2F131E]">Create Owner Credentials</h2>
                <p className="text-xs text-[#6B575E]">
                  Configure the primary owner account for Avencia Perfumes.
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 text-xs font-medium flex items-center gap-2.5 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#B69A65]" />
                    Owner Name
                  </label>
                  <Input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Foli Solomon"
                    className="bg-white border-[#E6DFD3] text-[#2F131E] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#B69A65]" />
                    Owner Email
                  </label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@avencialuxury.com"
                    className="bg-white border-[#E6DFD3] text-[#2F131E] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#B69A65]" />
                    Owner Password
                  </label>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="bg-white border-[#E6DFD3] text-[#2F131E] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2F131E] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#B69A65]" />
                    Setup Secret (Optional if not enforced)
                  </label>
                  <Input
                    type="password"
                    value={setupSecret}
                    onChange={(e) => setSetupSecret(e.target.value)}
                    placeholder="Configured server setup secret"
                    className="bg-white border-[#E6DFD3] text-[#2F131E] focus:border-[#B69A65] text-sm h-11 rounded-xl"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full bg-[#451E2D] hover:bg-[#5A2A3D] text-[#F3EBDD] font-bold h-11 text-sm border-0 rounded-full shadow-lg"
                  isLoading={loading}
                >
                  <span>Initialize Owner Account</span>
                  <ArrowRight className="w-4 h-4 ml-2 text-[#B69A65]" />
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
