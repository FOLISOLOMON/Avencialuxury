"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { LogOut, Package, Sparkles, UserCheck } from "lucide-react";
import type { StorefrontCustomerProfileDTO } from "@/lib/storefront/types";
import { FRAGRANCE_FINDER_VIBES } from "@/lib/storefront/catalog-core";
import { formatCurrency } from "@/lib/utils";

export function AccountClient() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<StorefrontCustomerProfileDTO | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);

  // Auth form fields
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [deliveryLoc, setDeliveryLoc] = useState("");

  // Profile edit fields
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editVibes, setEditVibes] = useState<string[]>([]);
  const [editBudget, setEditBudget] = useState("");

  const loadAccount = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/storefront/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setProfile(null);
        return;
      }
      const json = await res.json();
      if (json.success && json.authenticated && json.data?.profile) {
        const p = json.data.profile as StorefrontCustomerProfileDTO;
        setProfile(p);
        setOrders(json.data.orders || []);
        setPurchases(json.data.purchases || []);
        setEditName(p.name);
        setEditEmail(p.email || "");
        setEditLocation(p.defaultDeliveryLocation || "");
        setEditVibes(p.preferredScentVibes || []);
        setEditBudget(p.budgetMax ? String(p.budgetMax) : "");
      } else {
        setProfile(null);
      }
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccount();
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const endpoint =
        mode === "register"
          ? "/api/storefront/auth/register"
          : "/api/storefront/auth/login";
      const payload =
        mode === "register"
          ? {
              name,
              phone,
              email: email || null,
              password,
              defaultDeliveryLocation: deliveryLoc || null,
            }
          : { phone, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Authentication failed.");
      }
      await loadAccount();
    } catch (err: any) {
      setError(err.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const parsedBudget = editBudget.trim() ? Number(editBudget) : null;
      const res = await fetch("/api/storefront/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          email: editEmail || null,
          defaultDeliveryLocation: editLocation || null,
          preferredScentVibes: editVibes,
          budgetMax:
            parsedBudget !== null && Number.isFinite(parsedBudget) ? parsedBudget : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Could not update profile.");
      }
      setProfile(json.data);
      setSuccessMsg("Your details and fragrance preferences have been saved.");
    } catch (err: any) {
      setError(err.message || "Update failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/storefront/auth/logout", { method: "POST" });
    setProfile(null);
    setOrders([]);
    setPurchases([]);
  };

  if (loading) {
    return (
      <div className="rounded-3xl border border-[#451E2D]/12 bg-[#FAF6EE] p-10 text-center text-sm text-[#451E2D]/70">
        Loading your Avencia profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-lg mx-auto rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-9 space-y-6">
        <div className="space-y-1 text-center">
          <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
            Optional Customer Account
          </span>
          <h2
            className="text-3xl text-[#451E2D]"
            style={{ fontFamily: "var(--font-cormorant), serif" }}
          >
            {mode === "login" ? "Welcome Back" : "Create Your Profile"}
          </h2>
          <p className="text-xs text-[#451E2D]/70">
            Accounts are completely optional—you can always browse and place order requests as a
            guest.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-full bg-[#F3EBDD] p-1 border border-[#451E2D]/15">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`py-2 rounded-full text-xs uppercase tracking-[0.15em] transition-colors ${
              mode === "login" ? "bg-[#451E2D] text-[#F3EBDD]" : "text-[#451E2D]/70"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`py-2 rounded-full text-xs uppercase tracking-[0.15em] transition-colors ${
              mode === "register" ? "bg-[#451E2D] text-[#F3EBDD]" : "text-[#451E2D]/70"
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-[#8A1C1C]/30 bg-[#8A1C1C]/10 px-4 py-3 text-xs text-[#8A1C1C]">
            {error}
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1">
              Ghana Mobile Number *
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 055 123 4567"
              className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm"
            />
          </div>

          {mode === "register" && (
            <>
              <div>
                <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1">
                  Default Delivery Location (Optional)
                </label>
                <input
                  type="text"
                  value={deliveryLoc}
                  onChange={(e) => setDeliveryLoc(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] uppercase tracking-[0.16em] text-[#451E2D]/75 mb-1">
              Password *
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 px-4 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-60 text-xs uppercase tracking-[0.18em] font-medium"
          >
            {submitting
              ? "Please Wait..."
              : mode === "login"
              ? "Sign In"
              : "Create Account"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#451E2D] text-[#F3EBDD] flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <h2
              className="text-2xl text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              {profile.name}
            </h2>
            <p className="text-xs text-[#451E2D]/65">{profile.phone}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#451E2D]/25 text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:bg-[#451E2D]/8"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Profile & Scent Preferences */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-5 rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-[#451E2D]">
            <Sparkles className="w-4 h-4" />
            <h3
              className="text-2xl"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Details &amp; Scent Profile
            </h3>
          </div>

          {error && (
            <div className="rounded-xl bg-[#8A1C1C]/10 px-3 py-2 text-xs text-[#8A1C1C]">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl bg-[#451E2D]/10 px-3 py-2 text-xs text-[#451E2D]">
              {successMsg}
            </div>
          )}

          <div>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-[#451E2D]/65 mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-[#451E2D]/65 mb-1">
              Email
            </label>
            <input
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-[#451E2D]/65 mb-1">
              Default Delivery Location
            </label>
            <input
              type="text"
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-[#451E2D]/65 mb-1.5">
              Preferred Scent Vibes
            </label>
            <div className="flex flex-wrap gap-1.5">
              {FRAGRANCE_FINDER_VIBES.map((vibe) => {
                const active = editVibes.includes(vibe.id);
                return (
                  <button
                    key={vibe.id}
                    type="button"
                    onClick={() =>
                      setEditVibes((prev) =>
                        prev.includes(vibe.id)
                          ? prev.filter((x) => x !== vibe.id)
                          : [...prev, vibe.id]
                      )
                    }
                    className={`px-3 py-1.5 rounded-full text-[11px] border ${
                      active
                        ? "bg-[#451E2D] text-[#F3EBDD] border-[#451E2D]"
                        : "bg-[#F3EBDD] text-[#451E2D] border-[#451E2D]/20"
                    }`}
                  >
                    {vibe.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.16em] text-[#451E2D]/65 mb-1">
              Preferred Max Budget (GH₵)
            </label>
            <input
              type="number"
              min={0}
              value={editBudget}
              onChange={(e) => setEditBudget(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-[#451E2D] text-[#F3EBDD] text-xs uppercase tracking-[0.16em]"
          >
            {submitting ? "Saving..." : "Save Preferences"}
          </button>
        </form>

        {/* Order Requests & Past Purchases */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#451E2D]">
                <Package className="w-4 h-4" />
                <h3
                  className="text-2xl"
                  style={{ fontFamily: "var(--font-cormorant), serif" }}
                >
                  Online Order Requests
                </h3>
              </div>
              <Link href="/shop" className="text-xs uppercase tracking-[0.14em] text-[#451E2D] underline">
                Shop More
              </Link>
            </div>

            {orders.length === 0 ? (
              <p className="text-xs text-[#451E2D]/65">
                You have not submitted any online order requests yet.
              </p>
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => (
                  <div
                    key={ord.orderReference}
                    className="rounded-2xl border border-[#451E2D]/12 bg-[#F3EBDD] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#451E2D]">
                        {ord.orderReference}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#451E2D] text-[#F3EBDD] text-[10px] uppercase tracking-[0.14em]">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="text-xs text-[#451E2D]/70">
                      {ord.items.map((i: any) => `${i.productName} ×${i.quantity}`).join(", ")}
                    </div>
                    <div className="flex justify-between text-xs pt-1">
                      <span className="text-[#451E2D]/55">
                        {new Date(ord.createdAt).toLocaleDateString()}
                      </span>
                      <strong className="text-[#451E2D]">
                        {formatCurrency(ord.subtotal, ord.currency)}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {purchases.length > 0 && (
            <div className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 space-y-4">
              <h3
                className="text-2xl text-[#451E2D]"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                Completed Purchase History
              </h3>
              <div className="space-y-3">
                {purchases.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-[#451E2D]/12 bg-[#F3EBDD] p-4 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-xs font-medium text-[#451E2D]">
                        {s.items
                          .map((si: any) => `${si.productName} ×${si.quantity}`)
                          .join(", ")}
                      </div>
                      <div className="text-[11px] text-[#451E2D]/60 mt-0.5">
                        {new Date(s.saleDate).toLocaleDateString()} · {s.paymentStatus}
                      </div>
                    </div>
                    <strong className="text-xs text-[#451E2D]">
                      {formatCurrency(s.totalAmount)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
