"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
} from "lucide-react";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export interface AccraParts {
  year: number;
  month: number; // 0-11
  day: number; // 1-31
  hour24: number; // 0-23
  minute: number; // 0-59
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseAccraInput(value: string | null | undefined): AccraParts | null {
  if (!value) return null;
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour24 = Number(match[4]);
  const minute = Number(match[5]);

  if (
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31 ||
    hour24 < 0 ||
    hour24 > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  const check = new Date(Date.UTC(year, month, day, hour24, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day, hour24, minute };
}

export function serializeAccraParts(parts: AccraParts): string {
  return `${parts.year}-${pad2(parts.month + 1)}-${pad2(parts.day)}T${pad2(
    parts.hour24
  )}:${pad2(parts.minute)}`;
}

function partsFromUtcDate(date: Date): AccraParts {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
    hour24: date.getUTCHours(),
    minute: date.getUTCMinutes(),
  };
}

export function formatAccraPickerDisplay(value: string | null | undefined): string {
  const parts = parseAccraInput(value);
  if (!parts) return "";
  const isPm = parts.hour24 >= 12;
  const hour12 = parts.hour24 % 12 || 12;
  return `${SHORT_MONTHS[parts.month]} ${parts.day}, ${parts.year} · ${pad2(
    hour12
  )}:${pad2(parts.minute)} ${isPm ? "PM" : "AM"} GMT`;
}

function compareDateKey(
  a: { year: number; month: number; day: number },
  b: { year: number; month: number; day: number }
): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

export interface AccraDateTimePickerProps {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  mode: "start" | "end";
  referenceStartValue?: string;
  error?: string;
  placeholder?: string;
}

export function AccraDateTimePicker({
  id,
  label,
  value,
  onChange,
  mode,
  referenceStartValue,
  error,
  placeholder,
}: AccraDateTimePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const labelId = useId();
  const errorId = useId();

  const parsed = useMemo(() => parseAccraInput(value), [value]);
  const refStartParsed = useMemo(
    () => parseAccraInput(referenceStartValue),
    [referenceStartValue]
  );

  const nowParts = useMemo(() => partsFromUtcDate(new Date()), []);

  const [viewYear, setViewYear] = useState<number>(
    () => parsed?.year ?? refStartParsed?.year ?? nowParts.year
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => parsed?.month ?? refStartParsed?.month ?? nowParts.month
  );

  useEffect(() => {
    if (!open) return;
    const seed = parsed ?? refStartParsed ?? partsFromUtcDate(new Date());
    setViewYear(seed.year);
    setViewMonth(seed.month);

    const rafId = window.requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, parsed, refStartParsed]);

  // Capture Escape so closing the picker does not dismiss the parent Sheet dialog
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open]);

  const activeTime = useMemo(() => {
    if (parsed) {
      return { hour24: parsed.hour24, minute: parsed.minute };
    }
    return mode === "end"
      ? { hour24: 23, minute: 59 }
      : { hour24: 9, minute: 0 };
  }, [parsed, mode]);

  const hour12 = activeTime.hour24 % 12 || 12;
  const period: "AM" | "PM" = activeTime.hour24 >= 12 ? "PM" : "AM";

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const startOffset = 1 - firstWeekday;
    const cells: Array<{
      year: number;
      month: number;
      day: number;
      inCurrentMonth: boolean;
    }> = [];

    for (let i = 0; i < 42; i++) {
      const d = new Date(Date.UTC(viewYear, viewMonth, startOffset + i));
      cells.push({
        year: d.getUTCFullYear(),
        month: d.getUTCMonth(),
        day: d.getUTCDate(),
        inCurrentMonth:
          d.getUTCFullYear() === viewYear && d.getUTCMonth() === viewMonth,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  const handleSelectDate = (year: number, month: number, day: number) => {
    onChange(
      serializeAccraParts({
        year,
        month,
        day,
        hour24: activeTime.hour24,
        minute: activeTime.minute,
      })
    );
    setViewYear(year);
    setViewMonth(month);
  };

  const updateTime = (nextHour24: number, nextMinute: number) => {
    const dateSeed = parsed ?? refStartParsed ?? partsFromUtcDate(new Date());
    onChange(
      serializeAccraParts({
        year: dateSeed.year,
        month: dateSeed.month,
        day: dateSeed.day,
        hour24: nextHour24,
        minute: nextMinute,
      })
    );
  };

  const handleHour12Change = (nextH12: number) => {
    const nextHour24 =
      period === "AM"
        ? nextH12 === 12
          ? 0
          : nextH12
        : nextH12 === 12
        ? 12
        : nextH12 + 12;
    updateTime(nextHour24, activeTime.minute);
  };

  const handlePeriodChange = (nextPeriod: "AM" | "PM") => {
    if (nextPeriod === period) return;
    const nextHour24 =
      nextPeriod === "AM"
        ? activeTime.hour24 >= 12
          ? activeTime.hour24 - 12
          : activeTime.hour24
        : activeTime.hour24 < 12
        ? activeTime.hour24 + 12
        : activeTime.hour24;
    updateTime(nextHour24, activeTime.minute);
  };

  const applyQuickPreset = (presetId: string) => {
    const now = new Date();
    const anchor =
      mode === "end" && refStartParsed
        ? new Date(
            Date.UTC(
              refStartParsed.year,
              refStartParsed.month,
              refStartParsed.day,
              refStartParsed.hour24,
              refStartParsed.minute
            )
          )
        : now;

    let target: Date;
    switch (presetId) {
      case "now":
        target = now;
        break;
      case "plus_1h":
        target = new Date(now.getTime() + 60 * 60 * 1000);
        break;
      case "tomorrow_9am": {
        target = new Date(
          Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() + 1,
            9,
            0
          )
        );
        break;
      }
      case "next_mon_9am": {
        const dayOfWeek = now.getUTCDay();
        const daysUntilMon = ((8 - dayOfWeek) % 7) || 7;
        target = new Date(
          Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() + daysUntilMon,
            9,
            0
          )
        );
        break;
      }
      case "plus_24h":
        target = new Date(anchor.getTime() + 24 * 60 * 60 * 1000);
        break;
      case "plus_3d":
        target = new Date(anchor.getTime() + 3 * 24 * 60 * 60 * 1000);
        break;
      case "plus_7d":
        target = new Date(anchor.getTime() + 7 * 24 * 60 * 60 * 1000);
        break;
      case "end_of_month":
        target = new Date(
          Date.UTC(
            anchor.getUTCFullYear(),
            anchor.getUTCMonth() + 1,
            0,
            23,
            59
          )
        );
        break;
      default:
        target = now;
    }

    const next = partsFromUtcDate(target);
    onChange(serializeAccraParts(next));
    setViewYear(next.year);
    setViewMonth(next.month);
  };

  const quickPresets =
    mode === "start"
      ? [
          { id: "now", label: "Now" },
          { id: "plus_1h", label: "+1 Hour" },
          { id: "tomorrow_9am", label: "Tomorrow 9:00 AM" },
          { id: "next_mon_9am", label: "Next Mon 9:00 AM" },
        ]
      : [
          { id: "plus_24h", label: "+24 Hours" },
          { id: "plus_3d", label: "+3 Days" },
          { id: "plus_7d", label: "+7 Days" },
          { id: "end_of_month", label: "End of Month" },
        ];

  const timePresets = [
    { label: "9:00 AM", hour24: 9, minute: 0 },
    { label: "12:00 PM", hour24: 12, minute: 0 },
    { label: "6:00 PM", hour24: 18, minute: 0 },
    { label: "11:59 PM", hour24: 23, minute: 59 },
  ];

  const displayLabel = formatAccraPickerDisplay(value);
  const todayUtc = partsFromUtcDate(new Date());

  return (
    <div className="space-y-2">
      <label
        id={labelId}
        htmlFor={id}
        className="block text-xs font-semibold text-foreground"
      >
        {label}
      </label>

      <div
        className={`flex items-center rounded-xl border bg-background transition-colors ${
          error
            ? "border-destructive"
            : open
            ? "border-foreground ring-1 ring-foreground/20"
            : "border-border hover:border-foreground/40"
        }`}
      >
        <button
          ref={triggerRef}
          id={id}
          type="button"
          aria-labelledby={labelId}
          aria-describedby={error ? errorId : undefined}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex-1 min-w-0 min-h-[44px] sm:min-h-[40px] px-3 flex items-center justify-between gap-2 text-left text-xs rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span
              className={`truncate ${
                displayLabel
                  ? "text-foreground font-medium"
                  : "text-muted-foreground"
              }`}
            >
              {displayLabel || placeholder || "Select date & time (GMT)"}
            </span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={`Clear ${label}`}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-muted-foreground hover:text-foreground border-l border-border rounded-r-xl transition-colors"
            title="Clear date and time"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {error && (
        <p id={errorId} role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}

      {open && (
        <div
          ref={panelRef}
          role="region"
          aria-label={`${label} selector`}
          className="rounded-2xl border border-border bg-card p-3.5 shadow-floating space-y-3.5"
        >
          {/* Quick Presets */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Quick Presets (Africa/Accra · GMT)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyQuickPreset(preset.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-secondary/60 hover:bg-primary hover:text-primary-foreground hover:border-primary text-[11px] font-medium transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Month Header */}
          <div className="flex items-center justify-between border-t border-border/70 pt-3">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
              className="w-9 h-9 rounded-lg border border-border bg-background hover:bg-secondary inline-flex items-center justify-center text-foreground transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="text-xs font-bold tracking-tight text-foreground">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </div>

            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
              className="w-9 h-9 rounded-lg border border-border bg-background hover:bg-secondary inline-flex items-center justify-center text-foreground transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Calendar Grid */}
          <div className="space-y-1">
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground py-1"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isSelected =
                  parsed &&
                  parsed.year === cell.year &&
                  parsed.month === cell.month &&
                  parsed.day === cell.day;
                const isToday =
                  todayUtc.year === cell.year &&
                  todayUtc.month === cell.month &&
                  todayUtc.day === cell.day;
                const isDisabled =
                  mode === "end" &&
                  refStartParsed !== null &&
                  compareDateKey(cell, refStartParsed) < 0;

                return (
                  <button
                    key={`${cell.year}-${cell.month}-${cell.day}`}
                    type="button"
                    disabled={isDisabled}
                    onClick={() =>
                      handleSelectDate(cell.year, cell.month, cell.day)
                    }
                    className={`h-9 rounded-lg text-xs font-medium transition-colors inline-flex items-center justify-center ${
                      isSelected
                        ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                        : isDisabled
                        ? "text-muted-foreground/30 cursor-not-allowed"
                        : cell.inCurrentMonth
                        ? isToday
                          ? "border border-foreground/40 text-foreground hover:bg-secondary"
                          : "text-foreground hover:bg-secondary"
                        : "text-muted-foreground/55 hover:bg-secondary/60"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Selector (12-hour AM/PM + Quick Times) */}
          <div className="border-t border-border/70 pt-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Time (GMT)</span>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label={`${label} hour`}
                  value={hour12}
                  onChange={(e) => handleHour12Change(Number(e.target.value))}
                  className="h-9 px-2 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => (
                    <option key={h} value={h}>
                      {pad2(h)}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-bold text-muted-foreground">:</span>
                <select
                  aria-label={`${label} minute`}
                  value={activeTime.minute}
                  onChange={(e) =>
                    updateTime(activeTime.hour24, Number(e.target.value))
                  }
                  className="h-9 px-2 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                >
                  {Array.from({ length: 60 }, (_, m) => (
                    <option key={m} value={m}>
                      {pad2(m)}
                    </option>
                  ))}
                </select>

                <div
                  role="group"
                  aria-label="AM or PM"
                  className="inline-flex rounded-lg border border-border bg-secondary p-0.5"
                >
                  {(["AM", "PM"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePeriodChange(p)}
                      className={`h-8 px-2.5 rounded-md text-[11px] font-semibold transition-colors ${
                        period === p
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {timePresets.map((tp) => {
                const isActive =
                  activeTime.hour24 === tp.hour24 &&
                  activeTime.minute === tp.minute;
                return (
                  <button
                    key={tp.label}
                    type="button"
                    onClick={() => updateTime(tp.hour24, tp.minute)}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                      isActive
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {tp.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="border-t border-border/70 pt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="h-8 px-3 rounded-lg border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-8 px-4 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-[11px] font-semibold transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
