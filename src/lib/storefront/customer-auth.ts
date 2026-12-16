import crypto from "crypto";
import { prisma, DEFAULT_BUSINESS_ID, ensureDefaultBusiness } from "@/lib/db/prisma";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  base64UrlToUtf8,
  bufferToBase64Url,
  getValidatedAuthSecret,
  hashToken,
  utf8ToBase64Url,
  base64UrlToUint8Array,
} from "@/lib/auth/token";
import { normalizeGhanaPhone } from "@/lib/connect/contact";
import { acquireFailClosedAdvisoryLock } from "@/lib/inventory/locking";
import type { StorefrontCustomerProfileDTO } from "./types";

export const CUSTOMER_SESSION_COOKIE_NAME = "avencia_customer_session";
export const CUSTOMER_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface CustomerTokenPayload {
  scope: "storefront_customer";
  accountId: string;
  businessId: string;
  sessionId: string;
  iat: number;
  exp: number;
}

async function getCustomerCryptoKey(): Promise<CryptoKey> {
  const keyData = getValidatedAuthSecret();
  return crypto.subtle.importKey(
    "raw",
    keyData as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signCustomerSessionToken(
  payload: Omit<CustomerTokenPayload, "scope" | "iat" | "exp">,
  expiresInSeconds = CUSTOMER_SESSION_MAX_AGE_SECONDS
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: CustomerTokenPayload = {
    scope: "storefront_customer",
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const encodedHeader = utf8ToBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const encodedPayload = utf8ToBase64Url(JSON.stringify(fullPayload));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const key = await getCustomerCryptoKey();
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(dataToSign)
  );
  return `${dataToSign}.${bufferToBase64Url(signature)}`;
}

export async function verifyCustomerSessionToken(
  token: string
): Promise<CustomerTokenPayload | null> {
  try {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const dataToVerify = `${encodedHeader}.${encodedPayload}`;
    const key = await getCustomerCryptoKey();
    const isValid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToUint8Array(encodedSignature) as unknown as BufferSource,
      new TextEncoder().encode(dataToVerify)
    );
    if (!isValid) return null;

    const header = JSON.parse(base64UrlToUtf8(encodedHeader));
    if (!header || header.alg !== "HS256") {
      return null;
    }

    const payload = JSON.parse(base64UrlToUtf8(encodedPayload)) as CustomerTokenPayload;
    if (payload.scope !== "storefront_customer" || !payload.accountId || !payload.sessionId) {
      return null;
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractCustomerTokenFromRequest(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";").map((c) => c.trim())) {
    if (part.startsWith(`${CUSTOMER_SESSION_COOKIE_NAME}=`)) {
      return decodeURIComponent(part.substring(CUSTOMER_SESSION_COOKIE_NAME.length + 1));
    }
  }
  return null;
}

export function toCustomerProfileDTO(account: any): StorefrontCustomerProfileDTO {
  return {
    id: account.id,
    name: account.name,
    phone: account.phone,
    email: account.email || null,
    defaultDeliveryLocation: account.defaultDeliveryLocation || null,
    preferredScentVibes: account.preferredScentVibes || [],
    preferredFamilies: account.preferredFamilies || [],
    preferredOccasions: account.preferredOccasions || [],
    preferredConcentration: account.preferredConcentration || null,
    budgetMax: account.budgetMax !== null && account.budgetMax !== undefined ? Number(account.budgetMax) : null,
  };
}

export async function createCustomerSession(params: {
  accountId: string;
  businessId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
}): Promise<{ token: string; sessionId: string }> {
  const expiresAt = new Date(Date.now() + CUSTOMER_SESSION_MAX_AGE_SECONDS * 1000);
  const entropy = `${params.accountId}-${Date.now()}-${crypto.randomBytes(32).toString("hex")}`;
  const tokenHash = await hashToken(entropy);

  const session = await prisma.storefrontCustomerSession.create({
    data: {
      accountId: params.accountId,
      tokenHash,
      expiresAt,
      userAgent: params.userAgent || null,
      ipAddress: params.ipAddress || null,
    },
  });

  const token = await signCustomerSessionToken({
    accountId: params.accountId,
    businessId: params.businessId,
    sessionId: session.id,
  });

  return { token, sessionId: session.id };
}

export async function registerStorefrontCustomer(params: {
  businessId?: string;
  name: string;
  phone: string;
  email?: string | null;
  password: string;
  defaultDeliveryLocation?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
}) {
  const businessId = params.businessId || DEFAULT_BUSINESS_ID;
  await ensureDefaultBusiness(businessId);

  const name = params.name.trim();
  if (name.length < 2) throw new Error("Please enter your full name.");
  if (!params.password || params.password.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }

  const normalized = normalizeGhanaPhone(params.phone);
  const passwordHash = await hashPassword(params.password);

  const account = await prisma.$transaction(
    async (tx) => {
      await acquireFailClosedAdvisoryLock(tx, `customer_account:${businessId}:${normalized.waDigits}`);

      const existingAccount = await tx.storefrontCustomerAccount.findUnique({
        where: {
          businessId_normalizedPhone: {
            businessId,
            normalizedPhone: normalized.waDigits,
          },
        },
      });

      if (existingAccount) {
        throw new Error("An account with this phone number already exists. Please sign in instead.");
      }

      // Security isolation: unverified self-registration must NOT auto-link to pre-existing
      // in-store CRM Customer records by phone number alone (prevents cross-customer history exposure).
      return tx.storefrontCustomerAccount.create({
        data: {
          businessId,
          customerId: null,
          name,
          phone: normalized.display,
          normalizedPhone: normalized.waDigits,
          email: params.email?.trim() || null,
          passwordHash,
          defaultDeliveryLocation: params.defaultDeliveryLocation?.trim() || null,
        },
      });
    },
    { maxWait: 10000, timeout: 20000 }
  );

  const { token } = await createCustomerSession({
    accountId: account.id,
    businessId,
    userAgent: params.userAgent,
    ipAddress: params.ipAddress,
  });

  return {
    account: toCustomerProfileDTO(account),
    token,
  };
}

export async function authenticateStorefrontCustomer(params: {
  businessId?: string;
  phone: string;
  password: string;
  userAgent?: string | null;
  ipAddress?: string | null;
}) {
  const businessId = params.businessId || DEFAULT_BUSINESS_ID;
  const normalized = normalizeGhanaPhone(params.phone);

  const account = await prisma.storefrontCustomerAccount.findUnique({
    where: {
      businessId_normalizedPhone: {
        businessId,
        normalizedPhone: normalized.waDigits,
      },
    },
  });

  if (!account || !account.isActive) {
    throw new Error("Invalid phone number or password.");
  }

  const valid = await verifyPassword(params.password, account.passwordHash);
  if (!valid) {
    throw new Error("Invalid phone number or password.");
  }

  const { token } = await createCustomerSession({
    accountId: account.id,
    businessId,
    userAgent: params.userAgent,
    ipAddress: params.ipAddress,
  });

  return {
    account: toCustomerProfileDTO(account),
    token,
  };
}

export async function getAuthenticatedStorefrontCustomer(req: Request) {
  const token = extractCustomerTokenFromRequest(req);
  if (!token) return null;

  const payload = await verifyCustomerSessionToken(token);
  if (!payload) return null;

  const session = await prisma.storefrontCustomerSession.findUnique({
    where: { id: payload.sessionId },
    include: { account: true },
  });

  if (!session || session.accountId !== payload.accountId || session.revokedAt !== null || session.expiresAt < new Date()) {
    return null;
  }
  if (!session.account || !session.account.isActive) {
    return null;
  }

  return {
    sessionId: session.id,
    account: session.account,
    profile: toCustomerProfileDTO(session.account),
  };
}
