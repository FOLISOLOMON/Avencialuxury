import React from "react";

interface OrderStepBarProps {
  activeStep: 1 | 2 | 3;
}

const STEPS = [
  { step: 1, code: "01", label: "Selection" },
  { step: 2, code: "02", label: "Request Details" },
  { step: 3, code: "03", label: "Confirmation" },
] as const;

export function OrderStepBar({ activeStep }: OrderStepBarProps) {
  return (
    <nav
      aria-label="Order request progress"
      className="border-b border-black/15 pb-4"
    >
      <ol className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {STEPS.map((item, index) => {
          const isActive = item.step === activeStep;
          const isDone = item.step < activeStep;
          return (
            <li key={item.code} className="flex items-center gap-3">
              <span
                className={`sf-mono text-[11px] uppercase tracking-[0.2em] inline-flex items-center gap-2 ${
                  isActive
                    ? "text-black font-semibold"
                    : isDone
                    ? "text-black/70"
                    : "text-neutral-400"
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 border text-[10px] ${
                    isActive
                      ? "bg-black text-white border-black"
                      : isDone
                      ? "bg-[#F4F4F4] text-black border-black/40"
                      : "bg-transparent text-neutral-400 border-black/15"
                  }`}
                >
                  {item.code}
                </span>
                <span>{item.label}</span>
              </span>
              {index < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block w-8 h-px bg-black/20"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
