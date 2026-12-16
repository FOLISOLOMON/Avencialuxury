/**
 * Validates and sanitizes client-supplied returnUrl / redirect paths
 * to prevent Open Redirect and DOM-based XSS (e.g. javascript:, //evil.com).
 */
export function sanitizeReturnUrl(
  raw: string | null | undefined,
  options?: { role?: string }
): string | null {
  if (!raw || typeof raw !== "string") return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject ASCII control chars (CR, LF, TAB, NUL, etc.) and backslashes
  if (/[\r\n\t\x00-\x1f\x7f\\]/.test(trimmed)) {
    return null;
  }

  // Must be a single-slash relative path, never protocol-relative (//) or absolute scheme
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "http://avencia.local");
  } catch {
    return null;
  }

  if (parsed.origin !== "http://avencia.local") {
    return null;
  }

  if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
    return null;
  }

  // Reject API and auth loop targets
  if (
    parsed.pathname === "/api" ||
    parsed.pathname.startsWith("/api/") ||
    parsed.pathname === "/login" ||
    parsed.pathname.startsWith("/login/")
  ) {
    return null;
  }

  // Enforce WORKER destination boundaries
  if (options?.role === "WORKER") {
    const isAllowedWorkerPath =
      parsed.pathname === "/mobile" ||
      parsed.pathname.startsWith("/mobile/") ||
      parsed.pathname === "/quick-price" ||
      parsed.pathname.startsWith("/quick-price/");
    if (!isAllowedWorkerPath) {
      return null;
    }
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
