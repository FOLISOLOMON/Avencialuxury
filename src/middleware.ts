import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/auth/token";
import { sanitizeReturnUrl } from "@/lib/auth/redirect";
import { isStorefrontPublicPath } from "@/lib/storefront/routes";

// Paths that do not require authentication
const PUBLIC_PATHS = [
  "/login",
  "/setup",
  "/forgot-password",
  "/connect",
  "/connect/vcard",
  "/manifest.json",
  "/manifest-mobile.json",
  "/favicon.ico",
  "/sw.js",
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Allow static assets, Next.js internal files, logos (never bypass /api/)
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/logo/") ||
    pathname.startsWith("/icons/") ||
    (!pathname.startsWith("/api/") &&
      /\.(?:png|jpe?g|webp|gif|svg|ico|css|js|mjs|map|woff2?|ttf|eot|json|txt|xml|webmanifest)$/i.test(
        pathname
      ))
  ) {
    return NextResponse.next();
  }

  // 2. Allow public auth APIs, public storefront APIs & exact automation cron endpoint only
  if (
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/storefront/") ||
    pathname === "/api/team/accept-invite" ||
    pathname === "/api/automation/cron"
  ) {
    return NextResponse.next();
  }

  // 3. Allow public pages
  if (
    PUBLIC_PATHS.includes(pathname) ||
    pathname.startsWith("/invite/") ||
    pathname.startsWith("/reset-password/") ||
    isStorefrontPublicPath(pathname)
  ) {
    const token = request.cookies.get("avencia_session")?.value;
    const isSessionInvalidated =
      pathname === "/login" &&
      (request.nextUrl.searchParams.get("session_expired") === "true" ||
        request.nextUrl.searchParams.get("session_revoked") === "true" ||
        request.nextUrl.searchParams.get("deactivated") === "true");

    if (isSessionInvalidated) {
      const response = NextResponse.next();
      if (token) {
        response.cookies.delete("avencia_session");
      }
      return response;
    }

    // If user is already authenticated, redirect them away from login/setup
    if (token) {
      const payload = await verifySessionToken(token);
      if (payload) {
        if (pathname === "/login" || pathname === "/setup") {
          const returnUrl = request.nextUrl.searchParams.get("returnUrl");
          const safeReturnUrl = sanitizeReturnUrl(returnUrl, { role: payload.role });
          const destination =
            safeReturnUrl || (payload.role === "WORKER" ? "/mobile" : "/");
          return NextResponse.redirect(new URL(destination, request.url));
        }
      }
    }
    return NextResponse.next();
  }

  // 4. Check for active session cookie
  const token = request.cookies.get("avencia_session")?.value;
  if (!token) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized: Please sign in." },
        { status: 401 }
      );
    }
    const isMobile = pathname.startsWith("/mobile");
    const loginUrl = new URL("/login", request.url);
    if (isMobile) {
      loginUrl.searchParams.set("mobile", "true");
    }
    if (pathname !== "/" && pathname !== "/login") {
      loginUrl.searchParams.set("returnUrl", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  // 5. Verify token payload
  const payload = await verifySessionToken(token);
  if (!payload) {
    // Invalid or expired token -> clear cookie and redirect
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Session expired or invalid: Please sign in again." },
        { status: 401 }
      );
    }
    const isMobile = pathname.startsWith("/mobile");
    const loginUrl = new URL("/login", request.url);
    if (isMobile) {
      loginUrl.searchParams.set("mobile", "true");
    }
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete("avencia_session");
    return response;
  }

  // 6. Role-based routing restrictions
  // Workers are restricted to the mobile application and /quick-price lookup only
  if (payload.role === "WORKER") {
    // If worker tries to access root desktop dashboard or (op) routes
    if (
      !pathname.startsWith("/mobile") &&
      !pathname.startsWith("/api/") &&
      pathname !== "/quick-price" &&
      !pathname.startsWith("/quick-price/")
    ) {
      return NextResponse.redirect(new URL("/mobile", request.url));
    }
  }

  // Inject user info into headers for downstream consumption
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-user-id", payload.userId);
  requestHeaders.set("x-user-role", payload.role);
  requestHeaders.set("x-user-email", payload.email);
  requestHeaders.set("x-session-id", payload.sessionId);
  requestHeaders.set("x-business-id", payload.businessId);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
