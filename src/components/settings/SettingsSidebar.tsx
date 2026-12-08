"use client";

import React from "react";
import Image from "next/image";
import { ArrowLeft, ChevronRight, Sliders } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettings } from "./SettingsContext";
import { SETTINGS_CATEGORIES } from "./categories";
import { UnsavedChangesModal } from "./UnsavedChangesModal";

export function SettingsSidebar() {
  const {
    activeCategory,
    activeCategoryMeta,
    selectCategory,
    handleGoToAvencia,
    showUnsavedModal,
    confirmDiscardAndExit,
    cancelExit,
    currentUser,
    userLoading,
  } = useSettings();

  const isOwner = currentUser?.role === "OWNER";

  return (
    <>
      <aside
        aria-label="Settings navigation"
        className="hidden md:flex flex-col w-64 lg:w-72 bg-[#451E2D] text-[#F3EBDD] h-full z-30 select-none flex-shrink-0 font-sans"
      >
        {/* Settings Navigation Header */}
        <div className="p-4 space-y-3">
          {/* Working "Go to Avencia" Back Navigation Control */}
          <button
            type="button"
            onClick={handleGoToAvencia}
            aria-label="Return to Avencia application"
            className="flex items-center gap-2 text-xs font-semibold text-[#F3EBDD]/80 hover:text-[#F3EBDD] px-3 py-1.5 rounded-xl bg-[#2F131E] hover:bg-[#5A2A3D] transition-all group cursor-pointer focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[#B69A65]"
          >
            <ArrowLeft className="w-4 h-4 text-[#B69A65] group-hover:-translate-x-1 transition-transform shrink-0" />
            <span className="tracking-tight">Go to Avencia</span>
          </button>

          {/* Settings Section Title and Concise Description */}
          <div className="pt-1 px-1">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-[#B69A65]/15 flex items-center justify-center text-[#B69A65] shrink-0">
                <Sliders className="w-3.5 h-3.5" />
              </div>
              <h2 className="text-sm font-bold tracking-tight text-[#F3EBDD]">
                Settings
              </h2>
            </div>
            <p className="text-[11px] text-[#F3EBDD]/65 mt-1 leading-snug">
              Preferences &amp; business configuration
            </p>
          </div>
        </div>

        {/* Categories Navigation List */}
        <nav
          aria-label="Settings categories"
          className="flex-1 px-3 py-2 space-y-1 overflow-y-auto custom-scrollbar"
        >
          <div className="px-3 pb-1 text-[10px] font-semibold text-[#F3EBDD]/45 uppercase tracking-wider">
            Categories
          </div>

          <div className="space-y-0.5">
            {SETTINGS_CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectCategory(cat.id)}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer",
                    isActive
                      ? "bg-[#5A2A3D] text-[#F3EBDD] font-semibold shadow-sm"
                      : "text-[#F3EBDD]/70 hover:bg-[#5A2A3D]/50 hover:text-[#F3EBDD]"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        "w-4 h-4 shrink-0",
                        isActive ? "text-[#B69A65]" : "text-[#F3EBDD]/65"
                      )}
                    />
                    <span className="truncate">{cat.name}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                    {cat.ownerOnly && !isActive && (
                      <span className="text-[9px] uppercase tracking-wide font-bold px-1.5 py-0.2 rounded-full bg-[#2F131E] text-[#F3EBDD]/75">
                        Owner
                      </span>
                    )}
                    {cat.badge && !isActive && (
                      <span className="text-[9px] uppercase tracking-wide font-bold px-1.5 py-0.2 rounded-full bg-[#B69A65]/20 text-[#B69A65]">
                        {cat.badge}
                      </span>
                    )}
                    <ChevronRight
                      className={cn(
                        "w-3.5 h-3.5 opacity-60",
                        isActive ? "text-[#B69A65]" : "text-[#F3EBDD]/50"
                      )}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Footer: User Identity & Business Context */}
        <div className="p-3.5">
          <div className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-[#2F131E] border border-[#F3EBDD]/10">
            <div className="w-8 h-8 rounded-xl bg-[#451E2D] border border-[#B69A65]/30 flex items-center justify-center shrink-0 overflow-hidden p-1">
              <Image
                src="/logo/avencia-mark-ivory.png"
                alt="Avencia"
                width={22}
                height={22}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F3EBDD] truncate leading-tight">
                {currentUser?.name || "Avencia"}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] text-[#B78A83] truncate leading-tight">
                  {currentUser?.role === "OWNER" ? "Business Owner" : "Worker Account"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Confirmation modal if user clicks Go to Avencia with unsaved form edits */}
      <UnsavedChangesModal
        isOpen={showUnsavedModal}
        categoryName={activeCategoryMeta.name}
        onConfirm={confirmDiscardAndExit}
        onCancel={cancelExit}
      />
    </>
  );
}
