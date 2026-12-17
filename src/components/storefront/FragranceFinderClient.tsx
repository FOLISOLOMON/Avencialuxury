"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ArrowRight, Check, MessageCircle, Sparkles } from "lucide-react";
import { FRAGRANCE_FINDER_VIBES } from "@/lib/storefront/catalog-core";
import { PRODUCT_LONGEVITY_OPTIONS } from "@/lib/storefront/fragrance-taxonomy";
import type {
  FragranceRecommendation,
  StorefrontCatalogFacets,
} from "@/lib/storefront/types";
import { buildFinderWhatsAppUrl } from "@/lib/storefront/whatsapp";
import { ProductCard } from "./ProductCard";
import { StaggerGrid } from "./motion/StaggerGrid";
import { ScentMistCanvas } from "./motion/ScentMistCanvas";
import { SplitHeading } from "./motion/SplitHeading";
import { DrawHairline } from "./motion/DrawHairline";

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
  const [longevity, setLongevity] = useState("");
  const [intendedFor, setIntendedFor] = useState("anyone");
  const [budgetMax, setBudgetMax] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<
    FragranceRecommendation[] | null
  >(null);
  const [closestAlternatives, setClosestAlternatives] = useState<
    FragranceRecommendation[]
  >([]);

  const resultsRef = useRef<HTMLElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const toggleItem = (
    list: string[],
    value: string,
    setter: (next: string[]) => void
  ) => {
    if (list.includes(value)) {
      setter(list.filter((i) => i !== value));
    } else {
      setter([...list, value]);
    }
  };

  const activeSteps = {
    s1: selectedVibes.length > 0,
    s2: selectedOccasions.length > 0,
    s3: Boolean(
      fragranceFamily ||
        concentration ||
        longevity ||
        intendedFor !== "anyone" ||
        budgetMax
    ),
    s4: recommendations !== null,
  };

  const completedCount =
    (activeSteps.s1 ? 1 : 0) +
    (activeSteps.s2 ? 1 : 0) +
    (activeSteps.s3 ? 1 : 0) +
    (activeSteps.s4 ? 1 : 0);
  const progressFraction = Math.max(0.12, completedCount / 4);

  useEffect(() => {
    const bar = progressBarRef.current;
    if (!bar) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) {
      bar.style.transform = `scaleX(${progressFraction})`;
      return;
    }

    gsap.to(bar, {
      scaleX: progressFraction,
      duration: 0.6,
      ease: "power3.out",
      overwrite: true,
    });
  }, [progressFraction]);

  useEffect(() => {
    if (recommendations !== null && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      const prefersReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!prefersReduced) {
        gsap.fromTo(
          resultsRef.current,
          { opacity: 0.4, y: 20 },
          { opacity: 1, y: 0, duration: 0.65, ease: "power3.out" }
        );
      }
    }
  }, [recommendations]);

  const hasAnySelection =
    selectedVibes.length > 0 ||
    selectedOccasions.length > 0 ||
    Boolean(fragranceFamily) ||
    Boolean(concentration) ||
    Boolean(longevity) ||
    intendedFor !== "anyone" ||
    Boolean(budgetMax.trim());

  const handleFind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnySelection) {
      setError(
        "Please select at least one scent character, occasion, intended wearer, family, concentration, longevity, or target budget before revealing matches."
      );
      return;
    }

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
          longevity: longevity || null,
          intendedFor,
          budgetMax:
            parsedBudget !== null &&
            Number.isFinite(parsedBudget) &&
            parsedBudget > 0
              ? parsedBudget
              : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Could not match fragrances right now.");
      }
      setRecommendations(json.data.recommendations || []);
      setClosestAlternatives(json.data.closestAlternatives || []);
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

  const briefParts = [
    selectedVibes.length > 0
      ? `${selectedVibes.length} character${selectedVibes.length === 1 ? "" : "s"}`
      : null,
    selectedOccasions.length > 0
      ? `${selectedOccasions.length} occasion${selectedOccasions.length === 1 ? "" : "s"}`
      : null,
    intendedFor !== "anyone" ? `For ${intendedFor}` : null,
    fragranceFamily || null,
    longevity || null,
    budgetMax ? `Max GH₵${budgetMax}` : null,
  ].filter(Boolean);

  return (
    <div>
      {/* Obsidian Atelier Masthead */}
      <section className="relative overflow-hidden bg-black text-white border-b border-white/15">
        <div aria-hidden="true" className="absolute inset-0 sf-grain" />
        <ScentMistCanvas density={18} className="absolute inset-0 z-[1]" />

        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-8">
          <div className="flex flex-wrap items-center gap-4 sf-mono text-[10px] uppercase tracking-[0.22em]">
            {[
              { code: "01", label: "Atmosphere", done: activeSteps.s1 },
              { code: "02", label: "Occasion", done: activeSteps.s2 },
              { code: "03", label: "Calibration", done: activeSteps.s3 },
              { code: "04", label: "Curation", done: activeSteps.s4 },
            ].map((step, i) => (
              <React.Fragment key={step.code}>
                <span
                  className={`inline-flex items-center gap-2 transition-colors duration-300 ${
                    step.done ? "text-white" : "text-neutral-500"
                  }`}
                >
                  <span
                    className={`w-5 h-5 border inline-flex items-center justify-center text-[9px] transition-colors duration-300 ${
                      step.done
                        ? "bg-white text-black border-white"
                        : "border-white/25 text-neutral-400"
                    }`}
                  >
                    {step.code}
                  </span>
                  <span>{step.label}</span>
                </span>
                {i < 3 && (
                  <span aria-hidden="true" className="hidden sm:inline text-neutral-700">
                    —
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>

          <div className="space-y-3">
            <span className="sf-mono text-[10px] uppercase tracking-[0.26em] text-neutral-400 block">
              Olfactory Consultation
            </span>
            <SplitHeading
              text="Fragrance Finder"
              as="h1"
              immediate
              className="sf-serif text-5xl sm:text-7xl font-normal text-white leading-[0.95]"
            />
            <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
              Share the mood, occasion, and parameters you have in mind. We score
              your preferences transparently against real in-stock Avencia inventory.
            </p>
          </div>
        </div>

        {/* Live Animated Monochrome Progress Bar */}
        <div className="relative z-10 h-[2px] w-full bg-white/10">
          <div
            ref={progressBarRef}
            className="h-full w-full bg-white origin-left will-change-transform"
            style={{ transform: "scaleX(0.12)" }}
          />
        </div>
      </section>

      {/* Consultation Form */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-16">
        <form onSubmit={handleFind} className="space-y-12">
          {/* Step 1: Scent Character Matrix */}
          <div className="space-y-5">
            <div className="space-y-3">
              <div>
                <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                  01 / Scent Character
                </span>
                <SplitHeading
                  text="Which atmosphere speaks to you?"
                  as="h2"
                  className="sf-serif text-3xl sm:text-4xl text-black mt-1"
                />
              </div>
              <DrawHairline />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-black/15 border border-black/15">
              {FRAGRANCE_FINDER_VIBES.map((vibe) => {
                const active = selectedVibes.includes(vibe.id);
                return (
                  <button
                    key={vibe.id}
                    type="button"
                    onClick={() =>
                      toggleItem(selectedVibes, vibe.id, setSelectedVibes)
                    }
                    className={`text-left p-6 transition-all duration-200 active:scale-[0.985] relative flex flex-col justify-between gap-4 ${
                      active
                        ? "bg-black text-white"
                        : "bg-white text-black hover:bg-[#F4F4F4]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="sf-serif text-2xl leading-tight">
                        {vibe.label}
                      </span>
                      <span
                        className={`w-5 h-5 border flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? "border-white bg-white text-black"
                            : "border-black/25 text-transparent"
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        active ? "text-neutral-300" : "text-neutral-500"
                      }`}
                    >
                      {vibe.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Occasion */}
          <div className="space-y-5">
            <div className="space-y-3">
              <div>
                <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                  02 / Occasion
                </span>
                <SplitHeading
                  text="Where will this fragrance be worn?"
                  as="h2"
                  className="sf-serif text-3xl sm:text-4xl text-black mt-1"
                />
              </div>
              <DrawHairline />
            </div>

            <div className="flex flex-wrap gap-2.5">
              {OCCASION_OPTIONS.map((occ) => {
                const active = selectedOccasions.includes(occ);
                return (
                  <button
                    key={occ}
                    type="button"
                    onClick={() =>
                      toggleItem(selectedOccasions, occ, setSelectedOccasions)
                    }
                    className={`px-5 py-3 border sf-mono text-[11px] uppercase tracking-[0.18em] transition-all active:scale-[0.97] ${
                      active
                        ? "bg-black text-white border-black"
                        : "bg-white text-black border-black/20 hover:border-black"
                    }`}
                  >
                    {occ}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Calibration */}
          <div className="space-y-5">
            <div className="space-y-3">
              <div>
                <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                  03 / Calibration
                </span>
                <SplitHeading
                  text="Optional Parameters"
                  as="h2"
                  className="sf-serif text-3xl sm:text-4xl text-black mt-1"
                />
              </div>
              <DrawHairline />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label
                  htmlFor="finder-intended-for"
                  className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5"
                >
                  Intended For
                </label>
                <select
                  id="finder-intended-for"
                  name="intendedFor"
                  value={intendedFor}
                  onChange={(e) => setIntendedFor(e.target.value)}
                  className="w-full h-11 px-3.5 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
                >
                  <option value="anyone">Anyone / Open</option>
                  <option value="women">Women</option>
                  <option value="men">Men</option>
                  <option value="unisex">Unisex</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="finder-family"
                  className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5"
                >
                  Fragrance Family
                </label>
                <select
                  id="finder-family"
                  name="fragranceFamily"
                  value={fragranceFamily}
                  onChange={(e) => setFragranceFamily(e.target.value)}
                  className="w-full h-11 px-3.5 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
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
                <label
                  htmlFor="finder-concentration"
                  className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5"
                >
                  Concentration
                </label>
                <select
                  id="finder-concentration"
                  name="concentration"
                  value={concentration}
                  onChange={(e) => setConcentration(e.target.value)}
                  className="w-full h-11 px-3.5 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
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
                <label
                  htmlFor="finder-longevity"
                  className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5"
                >
                  Longevity
                </label>
                <select
                  id="finder-longevity"
                  name="longevity"
                  value={longevity}
                  onChange={(e) => setLongevity(e.target.value)}
                  className="w-full h-11 px-3.5 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
                >
                  <option value="">Any Wear Duration</option>
                  {PRODUCT_LONGEVITY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="finder-budget-max"
                  className="block sf-mono text-[10px] uppercase tracking-[0.2em] text-neutral-500 mb-1.5"
                >
                  Target Budget (GH₵)
                </label>
                <input
                  id="finder-budget-max"
                  name="budgetMax"
                  type="number"
                  min={0}
                  step="10"
                  value={budgetMax}
                  onChange={(e) => setBudgetMax(e.target.value)}
                  placeholder={
                    facets.maxPrice > 0
                      ? `e.g. ${Math.round(facets.maxPrice)}`
                      : "Any budget"
                  }
                  className="w-full h-11 px-3.5 border border-black/25 bg-white text-xs text-black focus:border-black focus:outline-none"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="border-l-2 border-black bg-[#F4F4F4] px-4 py-3 text-xs text-black">
              {error}
            </div>
          )}

          {/* Live Scent Brief Bar */}
          <div className="bg-black text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1">
              <div className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-400">
                Live Scent Brief
              </div>
              <div className="text-sm text-white">
                {briefParts.length > 0
                  ? briefParts.join(" · ")
                  : "Select at least one character, occasion, wearer profile, or budget above"}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              data-cursor="EXPLORE"
              className="sf-btn-ink sf-btn-ink-neutral h-12 px-8 bg-white text-black hover:text-white disabled:opacity-60 sf-mono text-[11px] uppercase tracking-[0.2em] font-medium inline-flex items-center justify-center gap-2.5 shrink-0 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {loading ? "Curating Matches..." : "Reveal Curated Matches"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {/* Results Dossier */}
        {recommendations !== null && (
          <section ref={resultsRef} className="border-t border-black pt-14 space-y-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                  04 / Curated Match Dossier
                </span>
                <h2 className="sf-serif text-4xl sm:text-5xl text-black">
                  {recommendations.length > 0
                    ? "Matched to Your Profile"
                    : "No exact match in current stock"}
                </h2>
              </div>

              <a
                href={whatsappConsultHref}
                target="_blank"
                rel="noopener noreferrer"
                className="sf-btn-ink sf-btn-ink-dark inline-flex items-center gap-2 px-5 py-3 border border-black text-black sf-mono text-[10px] uppercase tracking-[0.2em] transition-colors self-start sm:self-auto"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Ask Concierge on WhatsApp</span>
              </a>
            </div>

            {recommendations.length === 0 && (
              <div className="border border-black/20 bg-[#FDFCFA] p-7 sm:p-9 space-y-4">
                <p className="text-sm text-neutral-700 leading-relaxed max-w-2xl">
                  None of our currently in-stock bottles match all of those exact
                  criteria at the moment. You can widen your budget or occasions,
                  or message our Accra concierge directly on WhatsApp for a
                  personal recommendation.
                </p>
                <a
                  href={whatsappConsultHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sf-btn-ink sf-btn-ink-neutral inline-flex items-center gap-2 px-6 py-3 bg-black text-white sf-mono text-[10px] uppercase tracking-[0.2em] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Consult Concierge on WhatsApp</span>
                </a>
              </div>
            )}

            {recommendations.length > 0 && (
              <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                {recommendations.map((rec, idx) => (
                  <div
                    key={rec.product.id}
                    data-stagger-item
                    className="flex flex-col justify-between gap-3"
                  >
                    <ProductCard
                      product={rec.product}
                      indexLabel={`MATCH 0${idx + 1}`}
                    />
                    {rec.reasons.length > 0 && (
                      <div className="bg-[#0A0A0A] text-white px-4 py-3 text-[11px] leading-relaxed border border-black">
                        <span className="sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-400 block mb-1">
                          Why It Matches
                        </span>
                        <span>{rec.reasons.join(" · ")}</span>
                      </div>
                    )}
                  </div>
                ))}
              </StaggerGrid>
            )}

            {recommendations.length === 0 && closestAlternatives.length > 0 && (
              <div className="pt-6 border-t border-black/15 space-y-6">
                <div className="space-y-1">
                  <span className="sf-mono text-[10px] uppercase tracking-[0.24em] text-neutral-500 block">
                    Closest Alternatives
                  </span>
                  <h3 className="sf-serif text-3xl text-black">
                    Adjacent In-Stock Options
                  </h3>
                </div>
                <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                  {closestAlternatives.map((alt, idx) => (
                    <div
                      key={alt.product.id}
                      data-stagger-item
                      className="flex flex-col justify-between gap-3"
                    >
                      <ProductCard
                        product={alt.product}
                        indexLabel={`ALT 0${idx + 1}`}
                      />
                      {alt.reasons.length > 0 && (
                        <div className="bg-[#F4F4F4] text-black px-4 py-3 text-[11px] leading-relaxed border border-black/20">
                          <span className="sf-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 block mb-1">
                            Close Match Note
                          </span>
                          <span>{alt.reasons.join(" · ")}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </StaggerGrid>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
