"use client";

import React, { useMemo, useState, useCallback } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface UsePaginationResult<T> {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  paginatedItems: T[];
  setPage: (next: number) => void;
  setPageSize: (size: number) => void;
}

export function usePagination<T>(
  items: T[],
  defaultPageSize = 10
): UsePaginationResult<T> {
  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const setPage = useCallback(
    (next: number) => {
      setPageState((prev) => {
        const target = Number.isFinite(next) ? next : prev;
        return Math.min(Math.max(1, target), Math.max(1, Math.ceil(items.length / pageSize)));
      });
    },
    [items.length, pageSize]
  );

  const setPageSize = useCallback((size: number) => {
    setPageSizeState(size > 0 ? size : 10);
    setPageState(1);
  }, []);

  const paginatedItems = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return items.slice(startIdx, startIdx + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    paginatedItems,
    setPage,
    setPageSize,
  };
}

export interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  compact?: boolean;
  className?: string;
}

function getPageNumbers(current: number, total: number): (number | "ellipsis-left" | "ellipsis-right")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | "ellipsis-left" | "ellipsis-right")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis-left");
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis-right");
  pages.push(total);
  return pages;
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  itemLabel = "items",
  compact = false,
  className,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const minOption = pageSizeOptions.length > 0 ? Math.min(...pageSizeOptions) : pageSize;

  if (totalItems === 0 || (totalPages <= 1 && totalItems <= minOption)) {
    return null;
  }

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);
  const pages = compact ? [] : getPageNumbers(page, totalPages);

  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 mt-4 border-t border-border font-sans select-none",
        className
      )}
    >
      {/* Left: Range Summary & Optional Page Size Selector */}
      <div className="flex items-center gap-3 flex-wrap justify-center sm:justify-start">
        <span className="text-xs text-muted-foreground tabular-nums">
          Showing <span className="font-semibold text-foreground">{start}–{end}</span> of{" "}
          <span className="font-semibold text-foreground">{totalItems}</span> {itemLabel}
        </span>

        {onPageSizeChange && !compact && (
          <div className="inline-flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={`Rows per page for ${itemLabel}`}
              className="h-7 px-2.5 rounded-full bg-card border border-border text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right: Monochrome Navigation Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
          className="h-8 px-3 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 whitespace-nowrap transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>

        {compact ? (
          <span className="px-2.5 text-xs font-medium text-muted-foreground tabular-nums whitespace-nowrap">
            Page <span className="text-foreground font-semibold">{page}</span> of {totalPages}
          </span>
        ) : (
          <div className="hidden xs:flex sm:flex items-center gap-1">
            {pages.map((entry) =>
              typeof entry === "number" ? (
                <button
                  key={entry}
                  type="button"
                  onClick={() => onPageChange(entry)}
                  aria-label={`Page ${entry}`}
                  aria-current={entry === page ? "page" : undefined}
                  className={cn(
                    "w-8 h-8 rounded-full text-xs tabular-nums transition-colors flex items-center justify-center",
                    entry === page
                      ? "bg-primary text-primary-foreground font-semibold shadow-subtle"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary font-medium"
                  )}
                >
                  {entry}
                </button>
              ) : (
                <span
                  key={entry}
                  className="w-6 text-center text-xs text-muted-foreground select-none"
                >
                  …
                </span>
              )
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          aria-label="Next page"
          className="h-8 px-3 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 whitespace-nowrap transition-colors"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
