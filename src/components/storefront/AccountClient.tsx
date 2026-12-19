"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, LogOut, Package, Sparkles, UserCheck } from "lucide-react";
import type { StorefrontCustomerProfileDTO } from "@/lib/storefront/types";
import { FRAGRANCE_FINDER_VIBES } from "@/lib/storefront/catalog-core";
import { formatCurrency } from "@/lib/utils";
import { ScentCircleCard } from "./ScentCircleCard";

export function AccountClient() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [profile, setProfile] = useState<StorefrontCustomerProfileDTO | null>(
    null
  );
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
            parsedBudget !== null && Number.isFinite(parsedBudget)
              ? parsedBudget
              : null,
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
      <div className="border border-black/15 bg-[#F4F4F4] p-12 text-center sf-mono text-xs uppercase tracking-[0.2em] text-neutral-500">
        Loading your Avencia profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-black bg-white">
        {/* Left: Obsidian Maison Privileges */}
        <div className="lg:col-span-5 bg-black text-white p-8 sm:p-12 flex flex-col justify-between gap-10">
          <div className="space-y-4">
            <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-400 block">
              Optional Client Profile
            </span>
            <h2 className="sf-serif text-4xl sm:text-5xl text-white leading-[1.02]">
              Maison Client Privileges
            </h2>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Accounts are completely optional—you can always browse and submit
              order requests as a guest. Creating a profile lets you track all
              requests and save your scent preferences.
            </p>
          </div>

          <ul className="space-y-3 border-t border-white/15 pt-6 sf-mono text-[11px] uppercase tracking-[0.16em] text-neutral-300">
            <li>01 · Prefilled delivery details at checkout</li>
            <li>02 · Live order request status archive</li>
            <li>03 · Saved olfactory vibes &amp; budget profile</li>
          </ul>
        </div>

        {/* Right: Sign In / Register Console */}
        <div className="lg:col-span-7 p-6 sm:p-12 space-y-7">
          <div className="grid grid-cols-2 border border-black/25">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`py-3 sf-mono text-[11px] uppercase tracking-[0.2em] transition-colors ${
                mode === "login"
                  ? "bg-black text-white"
                  : "bg-white text-neutral-600 hover:text-black"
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
              className={`py-3 border-l border-black/25 sf-mono text-[11px] uppercase tracking-[0.2em] transition-colors ${
                mode === "register"
                  ? "bg-black text-white"
                  : "bg-white text-neutral-600 hover:text-black"
              }`}
            >
              Register
            </button>
          </div>

          {error && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black">
              {error}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-5">
            {mode === "register" && (
              <div>
                <label className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
                />
              </div>
            )}

            <div>
              <label className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5">
                Ghana Mobile Number *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 055 123 4567"
                className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
              />
            </div>

            {mode === "register" && (
              <>
                <div>
                  <label className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
                  />
                </div>
                <div>
                  <label className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5">
                    Default Delivery Location (Optional)
                  </label>
                  <input
                    type="text"
                    value={deliveryLoc}
                    onChange={(e) => setDeliveryLoc(e.target.value)}
                    className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-600 mb-1.5">
                Password *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 px-4 border border-black/25 bg-white text-sm text-black focus:outline-none focus:border-black"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 bg-black text-white hover:bg-neutral-800 disabled:opacity-60 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium transition-colors"
            >
              {submitting
                ? "Please Wait..."
                : mode === "login"
                ? "Sign In"
                : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {/* Obsidian Member Dossier Header */}
      <div className="bg-black text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 border border-white/30 bg-white text-black flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="sf-mono text-[9px] uppercase tracking-[0.24em] text-neutral-400 block">
              Active Client Dossier
            </span>
            <h2 className="sf-serif text-3xl text-white">{profile.name}</h2>
            <p className="sf-mono text-xs text-neutral-400">{profile.phone}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="border border-white/20 px-4 py-2 text-center">
            <div className="sf-mono text-lg font-medium text-white">
              {orders.length}
            </div>
            <div className="sf-mono text-[9px] uppercase tracking-[0.18em] text-neutral-400">
              Requests
            </div>
          </div>
          <div className="border border-white/20 px-4 py-2 text-center">
            <div className="sf-mono text-lg font-medium text-white">
              {purchases.length}
            </div>
            <div className="sf-mono text-[9px] uppercase tracking-[0.18em] text-neutral-400">
              Completed
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 px-4 py-2.5 border border-white/30 sf-mono text-[10px] uppercase tracking-[0.18em] text-white hover:bg-white hover:text-black transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Editable Details & Scent Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-5 border border-black/15 bg-white p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-center gap-2 border-b border-black/12 pb-3">
            <Sparkles className="w-4 h-4 text-black" />
            <h3 className="sf-serif text-3xl text-black">
              Details &amp; Scent Profile
            </h3>
          </div>

          {error && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-3 py-2 text-xs text-black">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-3 py-2 text-xs text-black">
              {successMsg}
            </div>
          )}

          <div>
            <label className="block sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
            />
          </div>

          <div>
            <label className="block sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mb-1">
              Email
            </label>
            <input
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
            />
          </div>

          <div>
            <label className="block sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mb-1">
              Default Delivery Location
            </label>
            <input
              type="text"
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
            />
          </div>

          <div>
            <label className="block sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mb-2">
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
                    className={`px-3 py-1.5 border sf-mono text-[10px] uppercase tracking-[0.14em] transition-colors ${
                      active
                        ? "bg-black text-white border-black"
                        : "bg-white text-black border-black/20 hover:border-black"
                    }`}
                  >
                    {vibe.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block sf-mono text-[10px] uppercase tracking-[0.18em] text-neutral-500 mb-1">
              Preferred Max Budget (GH₵)
            </label>
            <input
              type="number"
              min={0}
              value={editBudget}
              onChange={(e) => setEditBudget(e.target.value)}
              className="w-full h-10 px-3 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 bg-black text-white hover:bg-neutral-800 disabled:opacity-50 sf-mono text-[11px] uppercase tracking-[0.2em] transition-colors"
          >
            {submitting ? "Saving..." : "Save Preferences"}
          </button>
        </form>

        {/* Right: Order Requests & Completed Purchase History */}
        <div className="lg:col-span-7 space-y-8">
          <ScentCircleCard />
          <div className="border border-black/15 bg-white p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between border-b border-black/12 pb-3">
              <div className="flex items-center gap-2 text-black">
                <Package className="w-4 h-4" />
                <h3 className="sf-serif text-3xl">Online Order Requests</h3>
              </div>
              <Link
                href="/shop"
                className="sf-mono text-[10px] uppercase tracking-[0.18em] text-black underline underline-offset-4"
              >
                Shop More
              </Link>
            </div>

            {orders.length === 0 ? (
              <p className="text-xs text-neutral-500">
                You have not submitted any online order requests yet.
              </p>
            ) : (
              <div className="divide-y divide-black/12 border-b border-black/12">
                {orders.map((ord) => (
                  <div key={ord.orderReference} className="py-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/order-status?ref=${encodeURIComponent(
                          ord.orderReference
                        )}`}
                        className="sf-mono text-xs font-semibold text-black hover:underline inline-flex items-center gap-1"
                      >
                        <span>{ord.orderReference}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </Link>
                      <span className="px-2.5 py-1 bg-black text-white sf-mono text-[9px] uppercase tracking-[0.16em]">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="text-xs text-neutral-600">
                      {ord.items
                        .map((i: any) => `${i.productName} ×${i.quantity}`)
                        .join(", ")}
                    </div>
                    <div className="flex justify-between items-baseline pt-1">
                      <span className="sf-mono text-[10px] text-neutral-500">
                        {new Date(ord.createdAt).toLocaleDateString()}
                      </span>
                      <strong className="sf-mono text-xs text-black">
                        {formatCurrency(ord.subtotal, ord.currency)}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {purchases.length > 0 && (
            <div className="border border-black/15 bg-[#F4F4F4] p-6 sm:p-8 space-y-5">
              <h3 className="sf-serif text-3xl text-black border-b border-black/12 pb-3">
                Completed Purchase History
              </h3>
              <div className="divide-y divide-black/12">
                {purchases.map((s) => (
                  <div
                    key={s.id}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-xs font-medium text-black">
                        {s.items
                          .map((si: any) => `${si.productName} ×${si.quantity}`)
                          .join(", ")}
                      </div>
                      <div className="sf-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500 mt-1">
                        {new Date(s.saleDate).toLocaleDateString()} ·{" "}
                        {s.paymentStatus}
                      </div>
                    </div>
                    <strong className="sf-mono text-xs text-black">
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
