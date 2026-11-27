/**
 * push-config.ts
 *
 * Dedicated VAPID configuration provider without internal `@/lib/db/prisma` aliases,
 * making it directly testable under standard Node ESM and runnable across all runtimes.
 */
import webpush from "web-push";

let vapidConfigured = false;

export function isPushConfigured(): boolean {
  const publicKey =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  return Boolean(publicKey && privateKey);
}

export function configureVapid(): boolean {
  if (vapidConfigured) return true;

  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@avencia.com";
  const publicKey =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();

  if (publicKey && privateKey) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  }

  return false;
}

export function resetVapidConfigurationForTesting(): void {
  vapidConfigured = false;
}

export function getPublicVapidKey(): string | null {
  const key =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    process.env.VAPID_PUBLIC_KEY?.trim();
  return key || null;
}
