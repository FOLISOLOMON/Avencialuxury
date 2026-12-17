"use client";

import React, { useState, Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { sanitizeReturnUrl } from "@/lib/auth/redirect";

function LoginHeroBackdrop() {
  return (
    <div className="absolute inset-0 bg-[#09090B] overflow-hidden pointer-events-none select-none">
      {/* Radial Silver-White Rim Light Glow */}
      <div
        className="absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full opacity-25 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(250,250,250,0.45) 0%, rgba(161,161,170,0.12) 45%, transparent 72%)",
        }}
      />
      <div
        className="absolute -bottom-32 right-0 w-[380px] h-[380px] rounded-full opacity-20 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(250,250,250,0.35) 0%, rgba(113,113,122,0.08) 50%, transparent 75%)",
        }}
      />

      {/* Architectural Faceted-Glass Noir SVG Polygons (Reference Image 3 Geometry) */}
      <svg
        viewBox="0 0 800 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="facetA" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FAFAFA" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#121215" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="facetB" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#09090B" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="facetC" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#E4E4E9" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#121215" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <polygon
          points="-40,80 340,-30 240,420 -60,340"
          fill="url(#facetA)"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
        />
        <polygon
          points="340,-30 840,90 520,460 240,420"
          fill="url(#facetB)"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth="1"
        />
        <polygon
          points="240,420 520,460 390,920 110,740"
          fill="url(#facetC)"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
        />
        <polygon
          points="520,460 850,320 840,940 390,920"
          fill="url(#facetA)"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />
        <polygon
          points="-60,340 240,420 110,740 -80,900"
          fill="url(#facetB)"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />

        {/* Crisp Architectural Rim Lines */}
        <line
          x1="0"
          y1="260"
          x2="800"
          y2="490"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth="1"
        />
        <line
          x1="340"
          y1="0"
          x2="180"
          y2="900"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />
      </svg>

      {/* Subtle Bottom Vignette */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/30 to-[#09090B]/60" />
    </div>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  const isMobile = searchParams.get("mobile") === "true";
  const returnUrl = searchParams.get("returnUrl");
  const isDeactivated = searchParams.get("deactivated") === "true";
  const isSessionRevoked = searchParams.get("session_revoked") === "true";
  const isSessionExpired = searchParams.get("session_expired") === "true";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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

      const safeReturnUrl = sanitizeReturnUrl(returnUrl, { role });
      let destination = "/";
      if (role === "WORKER") {
        destination = safeReturnUrl || "/mobile";
      } else if (safeReturnUrl) {
        destination = safeReturnUrl;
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

  const renderAlerts = () => (
    <>
      {isDeactivated && (
        <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
          <ShieldAlert className="w-4 h-4 flex-shrink-0" />
          <span>
            Your account has been deactivated by the administrator. Contact your
            manager if you believe this is an error.
          </span>
        </div>
      )}

      {isSessionRevoked && !isDeactivated && (
        <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
          <ShieldAlert className="w-4 h-4 flex-shrink-0" />
          <span>
            Your session has been terminated by the administrator. Please sign
            in again.
          </span>
        </div>
      )}

      {isSessionExpired && !isDeactivated && !isSessionRevoked && (
        <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
          <ShieldAlert className="w-4 h-4 flex-shrink-0" />
          <span>Your session has expired. Please sign in again.</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-destructive/15 border border-destructive/30 text-destructive text-xs font-medium flex items-center gap-2.5 animate-in fade-in duration-200">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-background text-foreground font-sans">
      {/* ========================================================= */}
      {/* DESKTOP VIEW (Reference Image 3 Split-Screen Bento)       */}
      {/* ========================================================= */}
      <div className="hidden lg:flex min-h-screen p-6 items-center justify-center bg-background">
        <div className="w-full max-w-6xl min-h-[660px] rounded-[28px] overflow-hidden border border-border bg-card shadow-floating grid grid-cols-12">
          {/* Left Panel: Architectural Noir Showcase */}
          <div className="col-span-6 relative bg-[#09090B] overflow-hidden flex flex-col justify-between p-10 text-white">
            <LoginHeroBackdrop />

            {/* Top Left Transparent White Logo */}
            <div className="relative z-10 flex items-center justify-between">
              <Image
                src="/logo/avencia-lockup-light.png"
                alt="Avencia"
                width={138}
                height={38}
                className="h-9 w-auto object-contain"
                priority
              />
              <span className="text-[11px] font-medium text-zinc-400 tracking-wider uppercase">
                Fragrance Retail OS
              </span>
            </div>

            {/* Bottom Left Editorial Headline + Indicator */}
            <div className="relative z-10 max-w-md space-y-4">
              <h1 className="text-3xl xl:text-4xl font-semibold tracking-[-0.03em] leading-[1.15] text-white">
                Operate Smarter.
                <br />
                Sell Faster.
                <br />
                Own Every Margin.
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Precision inventory, FIFO batch costing, and luxury retail sales
                — unified in one monochrome operating system.
              </p>

              {/* 3-Segment Monochrome Indicator Bar */}
              <div className="flex items-center gap-2 pt-2">
                <span className="h-1 w-8 rounded-full bg-white" />
                <span className="h-1 w-3 rounded-full bg-white/30" />
                <span className="h-1 w-3 rounded-full bg-white/30" />
              </div>
            </div>
          </div>

          {/* Right Panel: Crisp Monochrome Auth Form */}
          <div className="col-span-6 bg-card p-10 xl:p-14 flex flex-col justify-center">
            <div className="w-full max-w-md mx-auto space-y-6">
              <div className="space-y-1.5">
                <h2 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
                  Welcome Back!
                </h2>
                <p className="text-xs text-muted-foreground">
                  Sign in to access your Avencia workspace.
                </p>
              </div>

              {renderAlerts()}

              <form
                onSubmit={handleSubmit}
                className="space-y-4"
                suppressHydrationWarning
              >
                <div className="space-y-1.5">
                  <label htmlFor="login-email-desktop" className="text-xs font-medium text-foreground">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      id="login-email-desktop"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@avencialuxury.com"
                      className="pl-10 h-11 rounded-xl bg-secondary/50 border-border text-sm"
                      suppressHydrationWarning
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-password-desktop" className="text-xs font-medium text-foreground">
                      Password
                    </label>
                    <Link
                      href="/forgot-password"
                      className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                      Forgot Password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      id="login-password-desktop"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="pl-10 pr-10 h-11 rounded-xl bg-secondary/50 border-border text-sm"
                      suppressHydrationWarning
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full h-11 rounded-full text-sm font-semibold mt-2"
                  isLoading={loading}
                >
                  <span>Login</span>
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </Button>
              </form>

              <div className="pt-4 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-success" />
                  Role-Based Session Security
                </span>
                <Link
                  href="/setup"
                  className="text-foreground font-medium hover:underline"
                >
                  Owner setup
                </Link>
              </div>

              <p className="text-center text-xs text-muted-foreground">
                Need an account? Contact your administrator for an invitation.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* MOBILE VIEW (Reference Image 2 Curved Hero + Clean Auth)  */}
      {/* ========================================================= */}
      <div className="lg:hidden min-h-screen bg-background flex flex-col">
        {/* Top Curved Dark Hero */}
        <div className="relative h-[34vh] min-h-[220px] w-full bg-[#09090B] overflow-hidden flex items-center justify-center">
          <LoginHeroBackdrop />

          {/* Centered Transparent White Logo */}
          <div className="relative z-10 -mt-5 text-center px-6">
            <Image
              src="/logo/avencia-lockup-light.png"
              alt="Avencia"
              width={156}
              height={44}
              className="h-11 w-auto object-contain mx-auto"
              priority
            />
          </div>

          {/* Sweeping Curved Wave Cutout */}
          <svg
            viewBox="0 0 1440 160"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 right-0 w-full h-14 fill-background z-10"
            aria-hidden="true"
          >
            <path d="M0,115 C360,15 1080,15 1440,115 L1440,160 L0,160 Z" />
          </svg>
        </div>

        {/* Lower Form Area */}
        <div className="flex-1 px-6 pt-3 pb-10 flex flex-col justify-between max-w-md mx-auto w-full">
          <div className="space-y-6">
            <div className="text-center space-y-1">
              <h2 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
                Welcome back
              </h2>
              <p className="text-xs text-muted-foreground">
                Sign in to your account
              </p>
            </div>

            {renderAlerts()}

            <form
              onSubmit={handleSubmit}
              className="space-y-4"
              suppressHydrationWarning
            >
              <div className="relative">
                <label htmlFor="login-email-mobile" className="sr-only">
                  Email
                </label>
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="login-email-mobile"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter Email"
                  className="pl-10 h-12 rounded-xl bg-secondary/70 border-border text-sm"
                  suppressHydrationWarning
                />
              </div>

              <div className="space-y-1.5">
                <div className="relative">
                  <label htmlFor="login-password-mobile" className="sr-only">
                    Password
                  </label>
                  <Lock className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="login-password-mobile"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="pl-10 pr-10 h-12 rounded-xl bg-secondary/70 border-border text-sm"
                    suppressHydrationWarning
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex justify-end">
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Forgot Password?
                  </Link>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full h-12 rounded-full text-sm font-semibold mt-1"
                isLoading={loading}
              >
                <span>Login</span>
              </Button>
            </form>
          </div>

          <div className="pt-8 text-center space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Workers sign in via invite link sent by the owner.{" "}
              <Link
                href="/setup"
                className="text-foreground font-medium underline"
              >
                Owner setup
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground text-xs">
          Loading Avencia Terminal...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
