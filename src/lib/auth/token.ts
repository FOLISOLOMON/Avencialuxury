/**
 * Edge-compatible JWT and Cryptographic Token Utility using Web Crypto API
 * Usable across Next.js Middleware (Edge Runtime) and Node.js Server Handlers.
 */

export interface SessionPayload {
  userId: string;
  email: string;
  role: "OWNER" | "WORKER";
  businessId: string;
  sessionId: string;
  iat: number;
  exp: number; // Unix timestamp in seconds
}

/**
 * Resolves and validates the authoritative authentication secret.
 * Enforces fail-closed behavior:
 * - Must be defined and non-empty.
 * - Must contain at least 32 bytes (256 bits) of entropy in UTF-8 byte length.
 * - Throws a descriptive error in all environments if missing or insufficient.
 */
export function getValidatedAuthSecret(): Uint8Array {
  const rawSecret = process.env.AUTH_SECRET?.trim();
  if (!rawSecret) {
    throw new Error(
      "[AuthSecurity] AUTH_SECRET is not configured. Authentication operations fail closed."
    );
  }

  const encoder = new TextEncoder();
  const secretBytes = encoder.encode(rawSecret);

  // 32 bytes (256 bits) is the standard cryptographic minimum for HMAC-SHA256
  if (secretBytes.byteLength < 32) {
    throw new Error(
      `[AuthSecurity] AUTH_SECRET has insufficient entropy (${secretBytes.byteLength} bytes). Minimum 32 bytes required.`
    );
  }

  return secretBytes;
}

export function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64url");
  }
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToUint8Array(base64Url: string): Uint8Array {
  let base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function utf8ToBase64Url(str: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(str, "utf-8").toString("base64url");
  }
  const bytes = new TextEncoder().encode(str);
  return bufferToBase64Url(bytes);
}

export function base64UrlToUtf8(base64Url: string): string {
  if (typeof Buffer !== "undefined") {
    let base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    while (base64.length % 4) {
      base64 += "=";
    }
    return Buffer.from(base64, "base64").toString("utf-8");
  }
  const bytes = base64UrlToUint8Array(base64Url);
  return new TextDecoder().decode(bytes);
}

async function getCryptoKey(): Promise<CryptoKey> {
  const keyData = getValidatedAuthSecret();
  return crypto.subtle.importKey(
    "raw",
    keyData as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp">,
  expiresInSeconds = 30 * 24 * 60 * 60
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = utf8ToBase64Url(JSON.stringify(header));
  const encodedPayload = utf8ToBase64Url(JSON.stringify(fullPayload));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const key = await getCryptoKey();
  const encoder = new TextEncoder();
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(dataToSign));
  const encodedSignature = bufferToBase64Url(signatureBuffer);

  return `${dataToSign}.${encodedSignature}`;
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const dataToVerify = `${encodedHeader}.${encodedPayload}`;

    const key = await getCryptoKey();
    const encoder = new TextEncoder();
    const sigBytes = base64UrlToUint8Array(encodedSignature);

    const isValid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes as unknown as BufferSource,
      encoder.encode(dataToVerify)
    );

    if (!isValid) return null;

    const header = JSON.parse(base64UrlToUtf8(encodedHeader));
    if (!header || header.alg !== "HS256") {
      return null;
    }

    const payload: SessionPayload = JSON.parse(base64UrlToUtf8(encodedPayload));
    if ((payload as any).scope && (payload as any).scope !== "staff") {
      return null; // Reject non-staff tokens (e.g. storefront customer tokens)
    }
    if (
      typeof payload.userId !== "string" ||
      !payload.userId.trim() ||
      typeof payload.sessionId !== "string" ||
      !payload.sessionId.trim() ||
      typeof payload.role !== "string" ||
      !payload.role.trim()
    ) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);

    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= now) {
      return null; // Missing, invalid, or expired
    }

    return payload;
  } catch (err) {
    return null;
  }
}

export async function hashToken(token: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(token);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
