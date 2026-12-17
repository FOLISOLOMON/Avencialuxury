"use client";

import { useEffect, useRef, type RefObject } from "react";

let activeScrollLocks = 0;
let savedBodyOverflow: string | null = null;
const dialogStack: symbol[] = [];

function acquireBodyScrollLock() {
  if (typeof document === "undefined") return;
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  activeScrollLocks += 1;
}

function releaseBodyScrollLock() {
  if (typeof document === "undefined") return;
  if (activeScrollLocks > 0) {
    activeScrollLocks -= 1;
  }
  if (activeScrollLocks === 0) {
    document.body.style.overflow = savedBodyOverflow ?? "";
    savedBodyOverflow = null;
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(", ");

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
  );
}

export interface UseDialogA11yOptions {
  isOpen: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLElement | null>;
  lockScroll?: boolean;
  restoreFocus?: boolean;
}

/**
 * Provides Escape-to-close, focus trapping, initial/restored focus, and
 * ref-counted body scroll locking safe for stacked dialogs/sheets.
 */
export function useDialogA11y({
  isOpen,
  onClose,
  containerRef,
  lockScroll = true,
  restoreFocus = true,
}: UseDialogA11yOptions) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return;

    const dialogToken = Symbol("dialog");
    dialogStack.push(dialogToken);

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (lockScroll) {
      acquireBodyScrollLock();
    }

    const focusTimer = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusable = getFocusableElements(container);
      if (focusable.length > 0) {
        focusable[0].focus({ preventScroll: true });
      } else {
        if (!container.hasAttribute("tabindex")) {
          container.setAttribute("tabindex", "-1");
        }
        container.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      // Only handle keyboard events when this dialog is topmost in the stack
      if (dialogStack[dialogStack.length - 1] !== dialogToken) return;

      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab") {
        const container = containerRef.current;
        if (!container) return;
        const focusable = getFocusableElements(container);
        if (focusable.length === 0) {
          event.preventDefault();
          container.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeEl = document.activeElement;

        if (event.shiftKey) {
          if (activeEl === first || !container.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else {
          if (activeEl === last || !container.contains(activeEl)) {
            event.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      const idx = dialogStack.lastIndexOf(dialogToken);
      if (idx !== -1) {
        dialogStack.splice(idx, 1);
      }
      if (lockScroll) {
        releaseBodyScrollLock();
      }
      if (restoreFocus && previouslyFocused && previouslyFocused.isConnected) {
        window.requestAnimationFrame(() => {
          if (previouslyFocused.isConnected) {
            previouslyFocused.focus({ preventScroll: true });
          }
        });
      }
    };
  }, [isOpen, containerRef, lockScroll, restoreFocus]);
}
