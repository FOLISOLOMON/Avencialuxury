"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Mail, ArrowLeft, ArrowRight, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Request failed");
      }

      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || "An error occurred.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden font-sans">
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-white/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm sm:max-w-md relative z-10 space-y-6">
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
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Password Recovery
            </h1>
            <p className="text-[11px] text-zinc-400 font-medium tracking-wider uppercase mt-1">
              Avencia Security Terminal
            </p>
          </div>
        </div>

        <div className="bg-[#121215] border border-[#26262B] rounded-2xl p-6 sm:p-8 shadow-floating space-y-5">
          {submitted ? (
            <div className="text-center py-6 space-y-3 animate-in fade-in">
              <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-white">Recovery Instructions Sent</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                If an active account exists for <span className="text-white font-medium">{email}</span>, password reset instructions have been issued.
              </p>
              <div className="pt-4">
                <Link href="/login">
                  <Button variant="secondary" size="md" className="w-full rounded-full">
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Return to Sign In
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-white">Reset Account Password</h2>
                <p className="text-xs text-zinc-400">
                  Enter your registered email address. We will verify your identity without leaking account presence.
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-destructive/15 border border-destructive/30 text-red-300 text-xs font-medium flex items-center gap-2.5 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-zinc-400" />
                    Registered Email
                  </label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@avencialuxury.com"
                    className="bg-[#1A1A1F] border-[#26262B] text-white placeholder:text-zinc-500 focus:border-white text-sm h-11 rounded-xl"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full bg-white hover:bg-zinc-200 text-[#09090B] font-bold h-11 text-sm border-0 rounded-full shadow-lg"
                  isLoading={loading}
                >
                  <span>Request Reset Token</span>
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </form>

              <div className="pt-2 text-center">
                <Link
                  href="/login"
                  className="text-xs text-zinc-400 hover:text-white transition-colors inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
