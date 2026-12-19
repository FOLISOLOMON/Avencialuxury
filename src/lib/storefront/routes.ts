export const STOREFRONT_PUBLIC_PREFIXES = [
  "/store",
  "/shop",
  "/collections",
  "/fragrance-finder",
  "/cart",
  "/checkout",
  "/order-confirmation",
  "/order-status",
  "/contact",
  "/account",
  "/privacy",
  "/terms",
  "/shipping-returns",
  "/faq",
  "/about",
  "/review",
] as const;

export const INTERNAL_AUTH_PUBLIC_PREFIXES = [
  "/login",
  "/setup",
  "/forgot-password",
  "/reset-password",
  "/invite",
  "/connect",
  ...STOREFRONT_PUBLIC_PREFIXES,
] as const;

export function isStorefrontPublicPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return STOREFRONT_PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isPublicClientPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return INTERNAL_AUTH_PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
