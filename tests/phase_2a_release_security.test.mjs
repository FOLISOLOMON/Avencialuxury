import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

// Target modules under test
import {
  getValidatedAuthSecret,
  signSessionToken,
  verifySessionToken,
} from "../src/lib/auth/token.ts";
import {
  isPushConfigured,
  getPublicVapidKey,
  configureVapid,
  resetVapidConfigurationForTesting,
} from "../src/lib/services/push-config.ts";
import {
  parseDatabaseHost,
  isProductionOrCloudHost,
  validateScriptDatabaseTarget,
} from "../execution/db-safety.mjs";
import {
  validateClearDataTarget,
  CLEAR_DATA_OVERRIDE_PHRASE,
} from "../execution/clear_business_data.mjs";
import {
  validateRemoveWorkersTarget,
  REMOVE_WORKERS_OVERRIDE_PHRASE,
} from "../execution/remove_workers.mjs";

const VALID_TEST_SECRET = "avencia_secure_auth_secret_minimum_32_bytes_entropy_123456";

describe("Phase 2A Release Security Hardening Tests", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("1. AUTH_SECRET Fail-Closed & Entropy Validation", () => {
    it("1.1 Throws when AUTH_SECRET is missing or empty", () => {
      delete process.env.AUTH_SECRET;
      assert.throws(
        () => getValidatedAuthSecret(),
        /AUTH_SECRET is not configured/
      );

      process.env.AUTH_SECRET = "   ";
      assert.throws(
        () => getValidatedAuthSecret(),
        /AUTH_SECRET is not configured/
      );
    });

    it("1.2 Throws when AUTH_SECRET has less than 32 bytes of entropy", () => {
      process.env.AUTH_SECRET = "too_short_secret_25_bytes";
      assert.throws(
        () => getValidatedAuthSecret(),
        /insufficient entropy .* Minimum 32 bytes required/
      );
    });

    it("1.3 Signs and verifies valid session token with high-entropy secret", async () => {
      process.env.AUTH_SECRET = VALID_TEST_SECRET;

      const payload = {
        userId: "user_owner_1",
        email: "owner@avencia.com",
        role: "OWNER",
        businessId: "biz_default",
        sessionId: "sess_123",
      };

      const token = await signSessionToken(payload, 3600);
      assert.equal(typeof token, "string");
      assert.equal(token.split(".").length, 3);

      const verified = await verifySessionToken(token);
      assert.ok(verified);
      assert.equal(verified.userId, payload.userId);
      assert.equal(verified.role, "OWNER");
      assert.equal(verified.sessionId, payload.sessionId);
    });

    it("1.4 Rejects forged or tampered token signature", async () => {
      process.env.AUTH_SECRET = VALID_TEST_SECRET;

      const token = await signSessionToken(
        {
          userId: "user_worker_1",
          email: "worker@avencia.com",
          role: "WORKER",
          businessId: "biz_default",
          sessionId: "sess_worker",
        },
        3600
      );

      // Attempt role tampering by altering payload
      const parts = token.split(".");
      const forgedPayload = Buffer.from(
        JSON.stringify({
          userId: "user_worker_1",
          email: "worker@avencia.com",
          role: "OWNER", // Tampered
          businessId: "biz_default",
          sessionId: "sess_worker",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      ).toString("base64url");

      const tamperedToken = `${parts[0]}.${forgedPayload}.${parts[2]}`;
      const result = await verifySessionToken(tamperedToken);
      assert.equal(result, null);
    });

    it("1.5 Token verification safely returns null when AUTH_SECRET is unconfigured", async () => {
      delete process.env.AUTH_SECRET;
      const result = await verifySessionToken("invalid.token.structure");
      assert.equal(result, null);
    });
  });

  describe("2. VAPID Push Notification Fallback Removal", () => {
    it("2.1 Returns isPushConfigured = false and public key null when VAPID keys are unset", () => {
      delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;

      assert.equal(isPushConfigured(), false);
      assert.equal(getPublicVapidKey(), null);
    });

    it("2.2 Returns isPushConfigured = true when valid environment keys are supplied", () => {
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "dummy_public_key_test_12345";
      process.env.VAPID_PRIVATE_KEY = "dummy_private_key_test_67890";

      assert.equal(isPushConfigured(), true);
      assert.equal(getPublicVapidKey(), "dummy_public_key_test_12345");
    });

    it("2.3 VAPID configuration fails closed and does not sign when keys are missing", () => {
      delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      resetVapidConfigurationForTesting();

      assert.equal(isPushConfigured(), false);
      assert.equal(configureVapid(), false);
      assert.equal(getPublicVapidKey(), null);
    });
  });

  describe("3. Destructive Script Safeguards (clear_business_data & remove_workers)", () => {
    it("3.1 Correctly classifies production, cloud, and Neon hostnames", () => {
      assert.equal(isProductionOrCloudHost("ep-cool-butterfly-123.eu-central-1.aws.neon.tech"), true);
      assert.equal(isProductionOrCloudHost("db.random.supabase.co"), true);
      assert.equal(isProductionOrCloudHost("postgres.render.com"), true);
      assert.equal(isProductionOrCloudHost("remote-rds.amazonaws.com"), true);
      assert.equal(isProductionOrCloudHost("localhost"), false);
      assert.equal(isProductionOrCloudHost("127.0.0.1"), false);
      assert.equal(isProductionOrCloudHost("::1"), false);
    });

    it("3.2 clear_business_data rejects execution without quarantine override", () => {
      assert.throws(
        () =>
          validateClearDataTarget({
            databaseUrl: "postgresql://user:pass@localhost:5432/avencia",
            confirm: true,
            quarantineOverride: "wrong_phrase",
          }),
        /QUARANTINED.*clear_business_data.mjs is quarantined/
      );
    });

    it("3.3 clear_business_data rejects execution on cloud/Neon database even with override", () => {
      assert.throws(
        () =>
          validateClearDataTarget({
            databaseUrl: "postgresql://user:pass@ep-prod-db.neon.tech/avencia",
            confirm: true,
            quarantineOverride: CLEAR_DATA_OVERRIDE_PHRASE,
            targetHost: "ep-prod-db.neon.tech",
          }),
        /PRODUCTION BLOCK.*Refusing to run clear_business_data.mjs against non-local\/cloud target/
      );
    });

    it("3.4 remove_workers rejects execution on remote target", () => {
      assert.throws(
        () =>
          validateRemoveWorkersTarget({
            databaseUrl: "postgresql://user:pass@supabase.com:5432/avencia",
            confirm: true,
            quarantineOverride: REMOVE_WORKERS_OVERRIDE_PHRASE,
            targetHost: "supabase.com",
          }),
        /PRODUCTION BLOCK.*Refusing to run remove_workers.mjs/
      );
    });

    it("3.5 Sibling scripts authorize only on local database with exact target host match and confirm", () => {
      const clearRes = validateClearDataTarget({
        databaseUrl: "postgresql://user:pass@localhost:5432/avencia_test",
        confirm: true,
        quarantineOverride: CLEAR_DATA_OVERRIDE_PHRASE,
        targetHost: "localhost",
      });
      assert.equal(clearRes.authorized, true);
      assert.equal(clearRes.hostname, "localhost");

      const workersRes = validateRemoveWorkersTarget({
        databaseUrl: "postgresql://user:pass@127.0.0.1:5432/avencia_test",
        confirm: true,
        quarantineOverride: REMOVE_WORKERS_OVERRIDE_PHRASE,
        targetHost: "127.0.0.1",
      });
      assert.equal(workersRes.authorized, true);
      assert.equal(workersRes.hostname, "127.0.0.1");
    });
  });
});
