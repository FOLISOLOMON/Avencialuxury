export interface NormalizedPhone {
  raw: string;
  display: string;
  e164: string;
  waDigits: string;
}

/**
 * Validates and normalizes a Ghana mobile phone number into display, E.164, and WhatsApp wa.me formats.
 * Accepts only valid 10-digit local Ghana mobile numbers (02x/05x...) or +233/233 international equivalents.
 * Throws an explicit Error on empty, malformed, wrong-length, or invalid-prefix inputs.
 */
export function normalizeGhanaPhone(phone: string): NormalizedPhone {
  if (typeof phone !== "string") {
    throw new Error("Invalid Ghana mobile phone number: input must be a string.");
  }

  const trimmed = phone.trim();
  if (!trimmed || !/^\+?[\d\s\-()]+$/.test(trimmed)) {
    throw new Error(`Invalid Ghana mobile phone number: "${phone}"`);
  }

  const compact = trimmed.replace(/[\s\-()]/g, "");

  let waDigits: string;
  let localTenDigits: string;

  if (/^0[25]\d{8}$/.test(compact)) {
    waDigits = `233${compact.slice(1)}`;
    localTenDigits = compact;
  } else if (/^\+?233[25]\d{8}$/.test(compact)) {
    waDigits = compact.startsWith("+") ? compact.slice(1) : compact;
    localTenDigits = `0${waDigits.slice(3)}`;
  } else {
    throw new Error(`Invalid Ghana mobile phone number: "${phone}"`);
  }

  const display = `${localTenDigits.slice(0, 3)} ${localTenDigits.slice(3, 6)} ${localTenDigits.slice(6)}`;

  return {
    raw: trimmed,
    display,
    e164: `+${waDigits}`,
    waDigits,
  };
}

/**
 * Builds an external WhatsApp deep link using https://wa.me/.
 */
export function buildWhatsAppHref(phone: string, message?: string): string {
  const { waDigits } = normalizeGhanaPhone(phone);
  if (!message || !message.trim()) {
    return `https://wa.me/${waDigits}`;
  }
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(message.trim())}`;
}

/**
 * Builds a native tel: URI in E.164 format.
 */
export function buildTelHref(phone: string): string {
  const { e164 } = normalizeGhanaPhone(phone);
  return `tel:${e164}`;
}

/**
 * Validates and normalizes an external HTTPS URL.
 * Rejects empty values, http:, javascript:, data:, or malformed URLs.
 */
export function sanitizeExternalHttpsUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Escapes special characters per RFC 6350 / vCard 3.0 text rules.
 */
export function escapeVCardValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export interface AvenciaVCardParams {
  displayName: string;
  organization: string;
  title: string;
  note: string;
  phones: Array<{ localNumber: string }>;
}

/**
 * Builds an RFC-compliant vCard 3.0 payload with strict CRLF line endings.
 */
export function buildAvenciaVCard(params: AvenciaVCardParams): string {
  const fn = escapeVCardValue(params.displayName);
  const org = escapeVCardValue(params.organization);
  const title = escapeVCardValue(params.title);
  const note = escapeVCardValue(params.note);

  const lines: string[] = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:;${fn};;;`,
    `FN:${fn}`,
    `ORG:${org}`,
    `TITLE:${title}`,
  ];

  for (const phone of params.phones) {
    const { e164 } = normalizeGhanaPhone(phone.localNumber);
    lines.push(`TEL;TYPE=CELL,VOICE:${e164}`);
  }

  lines.push(`NOTE:${note}`, "END:VCARD");

  return `${lines.join("\r\n")}\r\n`;
}

export interface ConfiguredDiscoveryLinks {
  instagramUrl: string | null;
  catalogueUrl: string | null;
}

/**
 * Resolves optional Instagram and Fragrance Catalogue URLs from public environment variables.
 * Unconfigured or non-HTTPS values return null so they stay hidden until configured.
 */
export function getConfiguredDiscoveryLinks(): ConfiguredDiscoveryLinks {
  return {
    instagramUrl: sanitizeExternalHttpsUrl(
      process.env.NEXT_PUBLIC_AVENCIA_INSTAGRAM_URL
    ),
    catalogueUrl: sanitizeExternalHttpsUrl(
      process.env.NEXT_PUBLIC_AVENCIA_CATALOGUE_URL
    ),
  };
}
