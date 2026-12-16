"use client";

import React, { useState } from "react";
import { MessageCircle, Sparkles, ArrowRight } from "lucide-react";
import {
  FRAGRANCE_FINDER_VIBES,
} from "@/lib/storefront/catalog-core";
import type {
  FragranceRecommendation,
  StorefrontCatalogFacets,
} from "@/lib/storefront/types";
import { buildFinderWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { ProductCard } from "./ProductCard";

interface FragranceFinderClientProps {
  facets: StorefrontCatalogFacets;
}

const OCCASION_OPTIONS = [
  "Daily Signature",
  "Work & Office",
  "Evening & Date Night",
  "Special Events",
  "Gifting",
];

export function FragranceFinderClient({ facets }: FragranceFinderClientProps) {
  const [selectedVibes, setSelectedVibes] = useState<string[]>([]);
  const [selectedOccasions, setSelectedOccasions] = useState<string[]>([]);
  const [fragranceFamily, setFragranceFamily] = useState("");
  const [concentration, setConcentration] = useState("");
  const [intendedFor, setIntendedFor] = useState("anyone");
  const [budgetMax, setBudgetMax] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<FragranceRecommendation[] | null>(
    null
  );

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((i) => i !== value));
    } else {
      setter([...list, value]);
    }
  };

  const handleFind = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const parsedBudget = budgetMax.trim() ? Number(budgetMax) : null;
      const res = await fetch("/api/storefront/fragrance-finder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vibes: selectedVibes,
          occasions: selectedOccasions,
          fragranceFamily: fragranceFamily || null,
          concentration: concentration || null,
          intendedFor,
          budgetMax:
            parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
              ? parsedBudget
              : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Could not match fragrances right now.");
      }
      setRecommendations(json.data.recommendations || []);
    } catch (err: any) {
      setError(err.message || "Unable to compute recommendations.");
    } finally {
      setLoading(false);
    }
  };

  const whatsappConsultHref = buildFinderWhatsAppUrl({
    vibes: selectedVibes,
    occasions: selectedOccasions,
    budgetMax: budgetMax.trim() ? Number(budgetMax) : null,
    topMatchName: recommendations?.[0]?.product.name || null,
  });

  return (
    <div className="space-y-12">
      <form
        onSubmit={handleFind}
        className="rounded-3xl border border-[#451E2D]/15 bg-[#FAF6EE] p-6 sm:p-10 space-y-8"
      >
        {/* Step 1: Scent Profiles */}
        <div className="space-y-3">
          <div>
            <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
              01 · Scent Character
            </span>
            <h2
              className="text-2xl sm:text-3xl text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Which atmosphere speaks to you?
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FRAGRANCE_FINDER_VIBES.map((vibe) => {
              const active = selectedVibes.includes(vibe.id);
              return (
                <button
                  key={vibe.id}
                  type="button"
                  onClick={() => toggleItem(selectedVibes, vibe.id, setSelectedVibes)}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    active
                      ? "bg-[#451E2D] text-[#F3EBDD] border-[#451E2D]"
                      : "bg-[#F3EBDD] text-[#451E2D] border-[#451E2D]/15 hover:border-[#451E2D]/40"
                  }`}
                >
                  <div className="text-sm font-medium">{vibe.label}</div>
                  <div
                    className={`text-xs mt-1 leading-relaxed ${
                      active ? "text-[#F3EBDD]/75" : "text-[#451E2D]/65"
                    }`}
                  >
                    {vibe.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Occasion */}
        <div className="space-y-3">
          <div>
            <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
              02 · Occasion
            </span>
            <h2
              className="text-2xl text-[#451E2D]"
              style={{ fontFamily: "var(--font-cormorant), serif" }}
            >
              Where will this fragrance be worn?
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {OCCASION_OPTIONS.map((occ) => {
              const active = selectedOccasions.includes(occ);
              return (
                <button
                  key={occ}
                  type="button"
                  onClick={() => toggleItem(selectedOccasions, occ, setSelectedOccasions)}
                  className={`px-4 py-2 rounded-full text-xs uppercase tracking-[0.14em] border transition-colors ${
                    active
                      ? "bg-[#451E2D] text-[#F3EBDD] border-[#451E2D]"
                      : "bg-[#F3EBDD] text-[#451E2D] border-[#451E2D]/20 hover:border-[#451E2D]"
                  }`}
                >
                  {occ}
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Optional Specifics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1.5">
              Intended For
            </label>
            <select
              value={intendedFor}
              onChange={(e) => setIntendedFor(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
            >
              <option value="anyone">Anyone / Open</option>
              <option value="women">Women</option>
              <option value="men">Men</option>
              <option value="unisex">Unisex</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1.5">
              Fragrance Family
            </label>
            <select
              value={fragranceFamily}
              onChange={(e) => setFragranceFamily(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
            >
              <option value="">Any Recorded Family</option>
              {facets.fragranceFamilies.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1.5">
              Concentration
            </label>
            <select
              value={concentration}
              onChange={(e) => setConcentration(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
            >
              <option value="">Any Concentration</option>
              {facets.concentrations.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] text-[#451E2D]/60 mb-1.5">
              Target Budget (GH₵)
            </label>
            <input
              type="number"
              min={0}
              step="10"
              value={budgetMax}
              onChange={(e) => setBudgetMax(e.target.value)}
              placeholder={facets.maxPrice > 0 ? `e.g. ${Math.round(facets.maxPrice)}` : "Any budget"}
              className="w-full h-11 px-3.5 rounded-xl border border-[#451E2D]/20 bg-[#F3EBDD] text-xs text-[#2A111B]"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#8A1C1C]/30 bg-[#8A1C1C]/10 px-4 py-3 text-xs text-[#8A1C1C]">
            {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <p className="text-xs text-[#451E2D]/65">
            Recommendations are matched transparently from real, in-stock Avencia inventory.
          </p>
          <button
            type="submit"
            disabled={loading}
            className="h-12 px-8 rounded-full bg-[#451E2D] text-[#F3EBDD] hover:bg-[#321420] disabled:opacity-60 text-xs uppercase tracking-[0.18em] font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>{loading ? "Curating Matches..." : "Reveal Recommendations"}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>

      {recommendations !== null && (
        <section className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <span className="text-[10px] uppercase tracking-[0.22em] text-[#451E2D]/60">
                Curated Selection
              </span>
              <h2
                className="text-3xl text-[#451E2D]"
                style={{ fontFamily: "var(--font-cormorant), serif" }}
              >
                {recommendations.length > 0
                  ? "Fragrances Matched to Your Preferences"
                  : "No available perfumes matched right now"}
              </h2>
            </div>
            <a
              href={whatsappConsultHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#451E2D]/30 text-xs uppercase tracking-[0.16em] text-[#451E2D] hover:bg-[#451E2D] hover:text-[#F3EBDD] transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Ask Concierge on WhatsApp</span>
            </a>
          </div>

          {recommendations.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {recommendations.map((rec) => (
                <div key={rec.product.id} className="space-y-2.5">
                  <ProductCard product={rec.product} />
                  {rec.reasons.length > 0 && (
                    <div className="rounded-xl border border-[#451E2D]/12 bg-[#FAF6EE] px-4 py-2.5 text-[11px] text-[#451E2D]/80">
                      <span className="font-semibold text-[#451E2D]">Why it matches:</span>{" "}
                      {rec.reasons.join(" · ")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
