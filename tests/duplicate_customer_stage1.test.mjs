/**
 * AVENCIA — MILESTONE 4 STAGE 1: DUPLICATE CUSTOMER PREVENTION TEST SUITE
 *
 * Covers:
 * 1. Ghanaian phone-number format equivalence (055..., +23355..., 23355...).
 * 2. Existing active customer detection in createCustomerWithDedupe + 409 contract.
 * 3. Same phone number allowed across different businesses (businessId isolation).
 * 4. Inactive customer does not block new customer registration.
 * 5. New customer creation when no match exists (including null phones).
 * 6. Mobile InlineCustomerModal duplicate-match UX and 409 handling contract.
 * 7. Offline sync reconciliation (200/409 duplicate + queued sale/debt ID rewrite + transient failure preservation).
 * 8. Concurrent duplicate creation serialization via fail-closed advisory lock.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { formatGhanaPhoneNumber } from "../src/lib/utils.ts";
import {
  DuplicateCustomerError,
  findActiveCustomerByNormalizedPhone,
  createCustomerWithDedupe,
} from "../src/lib/services/customer-dedupe-core.ts";
import { reconcilePendingCustomers } from "../src/lib/mobile/sync-customer-reconcile.ts";

function createInMemoryCustomerPrisma(seedCustomers = []) {
  const customers = seedCustomers.map((c) => ({ ...c }));
  let seq = customers.length + 1;
  const locks = new Map();
  const lockLog = [];

  async function acquireLock(_tx, lockKey) {
    lockLog.push(lockKey);
    const prev = locks.get(lockKey) || Promise.resolve();
    let release;
    const current = new Promise((res) => {
      release = res;
    });
    const tail = prev.then(() => current);
    locks.set(lockKey, tail);
    await prev;
    _tx._releases.push(() => {
      release();
      if (locks.get(lockKey) === tail) {
        locks.delete(lockKey);
      }
    });
  }

  const prisma = {
    async $transaction(fn) {
      const tx = {
        _releases: [],
        customer: {
          async findMany({ where }) {
            // Yield microtask to expose any race condition if lock wasn't held
            await Promise.resolve();
            return customers
              .filter((c) => {
                if (where?.businessId && c.businessId !== where.businessId) return false;
                if (where?.isActive !== undefined && c.isActive !== where.isActive) return false;
                if (where?.phone?.not === null && (c.phone === null || c.phone === undefined)) {
                  return false;
                }
                return true;
              })
              .map((c) => ({ ...c }));
          },
          async create({ data }) {
            const record = {
              id: `cust_${seq++}`,
              createdAt: new Date(Date.now() + seq),
              isActive: true,
              ...data,
            };
            customers.push(record);
            return { ...record };
          },
        },
      };
      try {
        return await fn(tx);
      } finally {
        for (const rel of tx._releases.reverse()) {
          rel();
        }
      }
    },
  };

  return { prisma, customers, acquireLock, lockLog };
}

describe("Milestone 4 Stage 1 — Duplicate Customer Prevention", () => {
  it("1. Normalizes Ghanaian phone-number formats equivalently", () => {
    assert.equal(formatGhanaPhoneNumber("0551234567"), "233551234567");
    assert.equal(formatGhanaPhoneNumber("+233551234567"), "233551234567");
    assert.equal(formatGhanaPhoneNumber("233551234567"), "233551234567");
    assert.equal(formatGhanaPhoneNumber("055 123-4567"), "233551234567");
    assert.equal(formatGhanaPhoneNumber("551234567"), "233551234567");
    assert.equal(formatGhanaPhoneNumber("invalid"), null);

    const stored = [
      { id: "c1", businessId: "biz_1", name: "Ama Stored 233", phone: "233551234567", isActive: true },
      { id: "c2", businessId: "biz_1", name: "Kofi Stored 024", phone: "0249998888", isActive: true },
    ];

    assert.equal(findActiveCustomerByNormalizedPhone(stored, "0551234567", formatGhanaPhoneNumber)?.id, "c1");
    assert.equal(findActiveCustomerByNormalizedPhone(stored, "+233551234567", formatGhanaPhoneNumber)?.id, "c1");
    assert.equal(findActiveCustomerByNormalizedPhone(stored, "233551234567", formatGhanaPhoneNumber)?.id, "c1");
    assert.equal(findActiveCustomerByNormalizedPhone(stored, "+233249998888", formatGhanaPhoneNumber)?.id, "c2");
  });

  it("2. Rejects duplicate active customer in same business across phone formats", async () => {
    const db = createInMemoryCustomerPrisma([
      {
        id: "cust_existing_1",
        businessId: "biz_1",
        name: "Akosua Mensah",
        phone: "233551234567",
        email: "akosua@example.com",
        notes: null,
        isActive: true,
      },
    ]);

    for (const phoneVariant of ["0551234567", "+233551234567", "233551234567"]) {
      await assert.rejects(
        () =>
          createCustomerWithDedupe(
            {
              businessId: "biz_1",
              name: "Akosua Duplicate",
              phone: phoneVariant,
            },
            {
              ensureDefaultBusiness: async () => {},
              formatPhone: formatGhanaPhoneNumber,
              acquireLock: db.acquireLock,
              prisma: db.prisma,
            }
          ),
        (err) => {
          assert.ok(err instanceof DuplicateCustomerError);
          assert.equal(err.code, "DUPLICATE_CUSTOMER_PHONE");
          assert.equal(err.existingCustomer.id, "cust_existing_1");
          assert.equal(err.existingCustomer.name, "Akosua Mensah");
          return true;
        }
      );
    }

    assert.equal(db.customers.length, 1);
  });

  it("3. Allows same phone number in different businesses (tenant isolation)", async () => {
    const db = createInMemoryCustomerPrisma([
      {
        id: "cust_biz1",
        businessId: "biz_1",
        name: "Ama Biz 1",
        phone: "233551234567",
        isActive: true,
      },
    ]);

    const created = await createCustomerWithDedupe(
      {
        businessId: "biz_2",
        name: "Ama Biz 2",
        phone: "0551234567",
      },
      {
        ensureDefaultBusiness: async () => {},
        formatPhone: formatGhanaPhoneNumber,
        acquireLock: db.acquireLock,
        prisma: db.prisma,
      }
    );

    assert.equal(created.businessId, "biz_2");
    assert.equal(created.phone, "233551234567");
    assert.equal(db.customers.length, 2);
  });

  it("4. Inactive customers do not match or block new registration", async () => {
    const db = createInMemoryCustomerPrisma([
      {
        id: "cust_inactive",
        businessId: "biz_1",
        name: "Old Inactive Client",
        phone: "233558889999",
        isActive: false,
      },
    ]);

    assert.equal(
      findActiveCustomerByNormalizedPhone(db.customers, "0558889999", formatGhanaPhoneNumber, "biz_1"),
      null
    );

    const created = await createCustomerWithDedupe(
      {
        businessId: "biz_1",
        name: "Active Client",
        phone: "+233558889999",
      },
      {
        ensureDefaultBusiness: async () => {},
        formatPhone: formatGhanaPhoneNumber,
        acquireLock: db.acquireLock,
        prisma: db.prisma,
      }
    );

    assert.equal(created.name, "Active Client");
    assert.equal(created.phone, "233558889999");
    assert.equal(db.customers.length, 2);
  });

  it("5. Creates new customer when phone is unique or omitted/null", async () => {
    const db = createInMemoryCustomerPrisma([
      {
        id: "cust_nophone",
        businessId: "biz_1",
        name: "Walk-In",
        phone: null,
        isActive: true,
      },
    ]);

    const withPhone = await createCustomerWithDedupe(
      { businessId: "biz_1", name: "Kwame", phone: "0507654321" },
      {
        ensureDefaultBusiness: async () => {},
        formatPhone: formatGhanaPhoneNumber,
        acquireLock: db.acquireLock,
        prisma: db.prisma,
      }
    );
    assert.equal(withPhone.phone, "233507654321");

    const withoutPhone = await createCustomerWithDedupe(
      { businessId: "biz_1", name: "Second Walk-In", phone: null },
      {
        ensureDefaultBusiness: async () => {},
        formatPhone: formatGhanaPhoneNumber,
        acquireLock: db.acquireLock,
        prisma: db.prisma,
      }
    );
    assert.equal(withoutPhone.phone, null);
    assert.equal(db.customers.length, 3);
  });

  it("6. Enforces API 409 contract and InlineCustomerModal Use Existing Customer flow", () => {
    const routeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/customers/route.ts"),
      "utf8"
    );
    assert.match(routeSrc, /DUPLICATE_CUSTOMER_PHONE/);
    assert.match(routeSrc, /status:\s*409/);
    assert.match(routeSrc, /existingCustomer:\s*serializePlainObject/);

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/mobile/InlineCustomerModal.tsx"),
      "utf8"
    );
    assert.match(modalSrc, /findActiveCustomerByNormalizedPhone/);
    assert.match(modalSrc, /formatGhanaPhoneNumber/);
    assert.match(modalSrc, /Use Existing Customer/);
    assert.match(modalSrc, /res\.status === 409 && json\.code === "DUPLICATE_CUSTOMER_PHONE"/);
    assert.match(modalSrc, /res\.status >= 400 && res\.status < 500/);

    const sellSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/mobile/sell/page.tsx"),
      "utf8"
    );
    assert.match(sellSrc, /<InlineCustomerModal[\s\S]*existingCustomers=\{customers\}/);

    const custPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/mobile/customers/page.tsx"),
      "utf8"
    );
    assert.match(custPageSrc, /<InlineCustomerModal[\s\S]*existingCustomers=\{customers\}/);
  });

  it("7. Reconciles offline customers, queued sales, and queued debt payments cleanly", async () => {
    const pendingCustomers = [
      { offlineId: "cust_off_dup", name: "Offline Dup", phone: "0551234567", status: "pending", retryCount: 0 },
      { offlineId: "cust_off_new", name: "Offline New", phone: "0201112222", status: "pending", retryCount: 0 },
      { offlineId: "cust_off_net", name: "Offline NetFail", phone: "0273334444", status: "pending", retryCount: 0 },
    ];
    const pendingSales = [
      { offlineId: "sale_1", customerId: "cust_off_dup", amountPaid: 200 },
      { offlineId: "sale_2", customerId: "cust_off_dup", amountPaid: 150 },
      { offlineId: "sale_3", customerId: "cust_off_new", amountPaid: 90 },
      { offlineId: "sale_4", customerId: "cust_existing_real", amountPaid: 50 },
      { offlineId: "sale_5", customerId: "cust_off_net", amountPaid: 75 },
    ];
    const pendingDebtPayments = [
      { offlineId: "debt_1", customerId: "cust_off_dup", amount: 100 },
    ];
    const cachedCustomers = [];

    const mapping = await reconcilePendingCustomers({
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.phone === "0551234567") {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              success: false,
              code: "DUPLICATE_CUSTOMER_PHONE",
              existingCustomer: {
                id: "cust_srv_existing",
                name: "Server Existing",
                phone: "233551234567",
              },
            }),
          };
        }
        if (body.phone === "0201112222") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                id: "cust_srv_new",
                name: "Offline New",
                phone: "233201112222",
              },
            }),
          };
        }
        throw new Error("Simulated network timeout");
      },
      getPendingCustomers: async () => [...pendingCustomers],
      removePendingCustomer: async (offlineId) => {
        const idx = pendingCustomers.findIndex((c) => c.offlineId === offlineId);
        if (idx >= 0) pendingCustomers.splice(idx, 1);
      },
      getPendingSales: async () => pendingSales,
      updatePendingSale: async (sale) => {
        const idx = pendingSales.findIndex((s) => s.offlineId === sale.offlineId);
        if (idx >= 0) pendingSales[idx] = { ...sale };
      },
      getPendingDebtPayments: async () => pendingDebtPayments,
      updatePendingDebtPayment: async (payment) => {
        const idx = pendingDebtPayments.findIndex((d) => d.offlineId === payment.offlineId);
        if (idx >= 0) pendingDebtPayments[idx] = { ...payment };
      },
      putCachedCustomer: async (cust) => {
        cachedCustomers.push(cust);
      },
      isAutoTrigger: true,
      maxAutoRetries: 3,
    });

    assert.deepEqual(mapping, {
      cust_off_dup: "cust_srv_existing",
      cust_off_new: "cust_srv_new",
    });

    // Queued sales rewritten cleanly in IndexedDB
    assert.equal(pendingSales.find((s) => s.offlineId === "sale_1")?.customerId, "cust_srv_existing");
    assert.equal(pendingSales.find((s) => s.offlineId === "sale_2")?.customerId, "cust_srv_existing");
    assert.equal(pendingSales.find((s) => s.offlineId === "sale_3")?.customerId, "cust_srv_new");
    assert.equal(pendingSales.find((s) => s.offlineId === "sale_4")?.customerId, "cust_existing_real");
    assert.equal(pendingSales.find((s) => s.offlineId === "sale_5")?.customerId, "cust_off_net");

    // Queued debt payment rewritten cleanly
    assert.equal(pendingDebtPayments[0].customerId, "cust_srv_existing");

    // Reconciled customers removed from pending, network-failed preserved for retry
    assert.deepEqual(pendingCustomers.map((c) => c.offlineId), ["cust_off_net"]);
    assert.deepEqual(cachedCustomers.map((c) => c.id), ["cust_srv_existing", "cust_srv_new"]);
  });

  it("8. Serializes concurrent duplicate creation attempts via advisory lock", async () => {
    const db = createInMemoryCustomerPrisma([]);
    const deps = {
      ensureDefaultBusiness: async () => {},
      formatPhone: formatGhanaPhoneNumber,
      acquireLock: db.acquireLock,
      prisma: db.prisma,
    };

    const results = await Promise.allSettled([
      createCustomerWithDedupe(
        { businessId: "biz_1", name: "Concurrent 1", phone: "0551112222" },
        deps
      ),
      createCustomerWithDedupe(
        { businessId: "biz_1", name: "Concurrent 2", phone: "+233551112222" },
        deps
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason instanceof DuplicateCustomerError);
    assert.equal(rejected[0].reason.existingCustomer.id, fulfilled[0].value.id);
    assert.equal(db.customers.length, 1);
    assert.deepEqual(db.lockLog, [
      "customer_phone:biz_1:233551112222",
      "customer_phone:biz_1:233551112222",
    ]);
  });
});
