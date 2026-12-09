/**
 * AVENCIA 2.0 — PHASE 2A CONDITIONAL REMEDIATION BEHAVIORAL TEST SUITE
 *
 * Executes actual production functions and service handlers (with in-memory mocks
 * where database interaction occurs) to verify Conditions 1 through 5:
 * - Condition 1 (DEF-01): Mobile draft idempotency key reuse across retries/uncertain responses,
 *   key rotation only on confirmed completion or explicit draft reset, online-authoritative
 *   offline blocking, and debt payment draft idempotency.
 * - Condition 2 (DEF-02): Sale idempotency marker preservation across notes editing,
 *   marker sanitization against brackets/injection, user-facing marker stripping,
 *   and concurrent in-transaction idempotent replay without duplicate SALE_CREATED audit events
 *   or duplicate stock deductions.
 * - Condition 3 (DEF-03): Sale editing and cancellation request business boundary enforcement,
 *   worker creator ownership enforcement, multi-sale FIFO active debt payment detection,
 *   and reversed debt payment unblocking.
 * - Condition 4 (DEF-04): Worker mobile POS unit-price lock, discount restriction,
 *   owner pricing/discount preservation, and server-confirmed receipt reconciliation.
 * - Condition 5 (DEF-05): Destructive restoration script quarantine and unconditional
 *   Neon production database block without executing any database connection.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createDraftIdempotencyKey,
  createDraftSubmissionController,
  canUserEditPriceOrDiscount,
  resolveAuthoritativeCartUnitPrice,
  resolveAuthoritativeDiscount,
  buildServerConfirmedSaleReceipt,
  buildServerConfirmedDebtReceipt,
} from "../src/lib/mobile/draft-idempotency.ts";
import {
  buildIdempotencyMarker,
  extractIdempotencyMarker,
  stripIdempotencyMarker,
  mergeNotesPreservingIdempotencyMarker,
  hasActiveDebtPaymentsForSale,
  validateSaleEditAuthorization,
  validateSaleCancellationRequestAuthorization,
  executeIdempotentSaleCreation,
} from "../src/lib/services/sales-idempotency-auth.ts";
import {
  parseDatabaseHost,
  isProductionOrCloudHost,
  validateRestorationTarget,
  QUARANTINE_OVERRIDE_PHRASE,
} from "../execution/restore_stock_and_clear_sales.mjs";

// ============================================================================
// CONDITION 1 (DEF-01): MOBILE DRAFT IDEMPOTENCY & RETRY RELIABILITY
// ============================================================================
describe("Condition 1 (DEF-01) — Mobile Draft Idempotency & Online-Authoritative Retries", () => {
  it("1.1 Retains the EXACT same draft idempotency key across timeouts, network errors, and retries", () => {
    const controller = createDraftSubmissionController("sale");
    const initialKey = controller.getKey();
    assert.ok(initialKey.startsWith("sale_idemp_"));

    // First attempt begins
    const attempt1Key = controller.beginSubmission({ isOnline: true });
    assert.equal(attempt1Key, initialKey);
    assert.equal(controller.isInFlight(), true);

    // Simulate network timeout / uncertain response
    const keyAfterFailure = controller.failSubmission();
    assert.equal(controller.isInFlight(), false);
    assert.equal(keyAfterFailure, initialKey, "Key MUST NOT change after a failed or uncertain response");

    // Second attempt (worker taps Complete Sale again)
    const attempt2Key = controller.beginSubmission({ isOnline: true });
    assert.equal(attempt2Key, initialKey, "Retry MUST reuse the exact same draft idempotency key");
    controller.failSubmission();
  });

  it("1.2 Blocks simultaneous double-tap submissions of the same draft", () => {
    const controller = createDraftSubmissionController("sale");
    controller.beginSubmission({ isOnline: true });

    assert.throws(
      () => controller.beginSubmission({ isOnline: true }),
      /already in progress/,
      "Concurrent double-tap while submission is in-flight must be blocked"
    );
    controller.failSubmission();
  });

  it("1.3 Rotates the draft idempotency key ONLY after confirmed completion or explicit draft abandonment", () => {
    const controller = createDraftSubmissionController("sale");
    const firstDraftKey = controller.getKey();

    controller.beginSubmission({ isOnline: true });
    const nextDraftKey = controller.completeSubmission();

    assert.notEqual(nextDraftKey, firstDraftKey, "Key must rotate after confirmed server completion");
    assert.equal(controller.getKey(), nextDraftKey);

    // Explicit abandonment ("Clear cart") also rotates key
    const afterAbandonKey = controller.resetDraft();
    assert.notEqual(afterAbandonKey, nextDraftKey, "Explicit cart clear must generate a fresh draft key");
  });

  it("1.4 Preserves online-authoritative behavior: blocks offline submission without marking completed or losing draft key", () => {
    const controller = createDraftSubmissionController("sale");
    const originalKey = controller.getKey();

    assert.throws(
      () => controller.beginSubmission({ isOnline: false }),
      /Online connection required/,
      "Offline submission must fail closed and require server confirmation"
    );

    assert.equal(controller.isCompleted(), false, "Offline draft must never be marked completed");
    assert.equal(controller.isInFlight(), false);
    assert.equal(controller.getKey(), originalKey, "Draft key must be preserved while offline for retry when back online");
  });

  it("1.5 Applies identical draft idempotency key retention and server confirmation to debt payments", () => {
    const debtController = createDraftSubmissionController("debt");
    const debtKey = debtController.getKey();
    assert.ok(debtKey.startsWith("debt_idemp_"));

    // Offline attempt preserves key
    assert.throws(() => debtController.beginSubmission({ isOnline: false }), /Online connection required/);
    assert.equal(debtController.getKey(), debtKey);

    // Online attempt + timeout retry reuses key
    assert.equal(debtController.beginSubmission({ isOnline: true }), debtKey);
    debtController.failSubmission();
    assert.equal(debtController.beginSubmission({ isOnline: true }), debtKey);

    // Confirmed server response reconciles authoritative payment and remaining balance
    const confirmedDebt = buildServerConfirmedDebtReceipt({
      serverData: {
        debtPayment: {
          id: "dp_101",
          amount: 150,
          paymentMethod: "MOBILE_MONEY",
        },
        previousBalance: 400,
        allocationBreakdown: [
          { saleId: "s1", amountApplied: 100 },
          { saleId: "s2", amountApplied: 50 },
        ],
        isIdempotentReplay: false,
      },
      previousCustomerDebt: 400,
      fallbackPaymentMethod: "CASH",
    });

    assert.equal(confirmedDebt.amount, 150);
    assert.equal(confirmedDebt.remaining, 250);
    assert.equal(confirmedDebt.paymentMethod, "MOBILE_MONEY");

    const rotatedKey = debtController.completeSubmission();
    assert.notEqual(rotatedKey, debtKey);
  });
});

// ============================================================================
// CONDITION 2 (DEF-02): SALE IDEMPOTENCY MARKER & CONCURRENT REPLAY AUDIT
// ============================================================================
describe("Condition 2 (DEF-02) — Sale Idempotency Marker Preservation & Concurrent Replay Safety", () => {
  it("2.1 Sanitizes malformed idempotency keys and strips brackets/injection characters", () => {
    assert.equal(buildIdempotencyMarker(null), null);
    assert.equal(buildIdempotencyMarker("   "), null);

    const maliciousKey = "sale_123][FAKE:NOTE]\n\r\t ";
    const marker = buildIdempotencyMarker(maliciousKey);
    assert.equal(marker, "[idemp:sale_123FAKE:NOTE]");
    assert.equal(extractIdempotencyMarker(`Customer pickup ${marker}`), "[idemp:sale_123FAKE:NOTE]");
  });

  it("2.2 Preserves [idemp:<key>] marker when editing or clearing sale notes while hiding marker from user-facing notes", () => {
    const originalDbNotes = "Deliver to East Legon [idemp:sale_idemp_998877]";

    // User-facing strip hides the internal marker
    assert.equal(stripIdempotencyMarker(originalDbNotes), "Deliver to East Legon");

    // Editing notes preserves the existing [idemp:...] marker
    const editedDbNotes = mergeNotesPreservingIdempotencyMarker(
      originalDbNotes,
      "Deliver to Cantonments instead"
    );
    assert.equal(editedDbNotes, "Deliver to Cantonments instead [idemp:sale_idemp_998877]");
    assert.equal(extractIdempotencyMarker(editedDbNotes), "[idemp:sale_idemp_998877]");
    assert.equal(stripIdempotencyMarker(editedDbNotes), "Deliver to Cantonments instead");

    // Clearing user notes completely STILL preserves the idempotency marker in DB
    const clearedDbNotes = mergeNotesPreservingIdempotencyMarker(originalDbNotes, "");
    assert.equal(clearedDbNotes, "[idemp:sale_idemp_998877]");
    assert.equal(stripIdempotencyMarker(clearedDbNotes), null);
  });

  it("2.3 Concurrent in-transaction idempotent replay returns original sale without duplicate stock deduction or duplicate SALE_CREATED audit log", async () => {
    const auditLogs = [];
    const notifications = [];
    const emittedEvents = [];
    let batchStockRemaining = 10;
    const salesTable = [];
    const invTxns = [];

    // Mock database simulating two requests where Request B enters $transaction right as Request A commits
    let simulateConcurrentInTxHit = false;

    const mockDb = {
      sale: {
        findFirst: async ({ where }) => {
          if (simulateConcurrentInTxHit) return null; // Misses pre-tx check to force in-tx replay path
          return (
            salesTable.find(
              (s) =>
                s.businessId === where.businessId &&
                where.notes?.contains &&
                s.notes?.includes(where.notes.contains)
            ) || null
          );
        },
        create: async ({ data }) => {
          const created = {
            id: `sale_${salesTable.length + 1}`,
            ...data,
            saleItems: data.saleItems.create,
          };
          salesTable.push(created);
          return created;
        },
      },
      batchItem: {
        findMany: async () => [
          {
            id: "bi_1",
            batchId: "batch_1",
            productId: "prod_1",
            unitCost: { toNumber: () => 100 },
            quantityRemaining: batchStockRemaining,
            batch: { reference: "BATCH-2026-01", purchaseDate: new Date("2026-01-01") },
          },
        ],
        updateMany: async ({ data }) => {
          batchStockRemaining -= data.quantityRemaining.decrement;
          return { count: 1 };
        },
      },
      batch: {
        findUnique: async () => ({
          id: "batch_1",
          businessId: "biz_1",
          status: "ACTIVE",
          batchItems: [{ quantityPurchased: 10, quantityRemaining: batchStockRemaining }],
        }),
      },
      inventoryTransaction: {
        create: async ({ data }) => {
          invTxns.push(data);
          return data;
        },
      },
      $transaction: async (fn) => {
        const tx = {
          $executeRaw: async () => 1,
          sale: {
            findFirst: async ({ where }) =>
              salesTable.find(
                (s) =>
                  s.businessId === where.businessId &&
                  where.notes?.contains &&
                  s.notes?.includes(where.notes.contains)
              ) || null,
            create: mockDb.sale.create,
          },
          batchItem: mockDb.batchItem,
          batch: mockDb.batch,
          inventoryTransaction: mockDb.inventoryTransaction,
        };
        return await fn(tx);
      },
    };

    const deps = {
      db: mockDb,
      audit: async (entry) => {
        auditLogs.push(entry);
      },
      notify: async (n) => {
        notifications.push(n);
      },
      emitEvent: (e) => {
        emittedEvents.push(e);
      },
      evalInventory: async () => {},
      ensureBiz: async () => {},
    };

    const saleInput = {
      businessId: "biz_1",
      creatorId: "worker_1",
      idempotencyKey: "sale_idemp_concurrent_test_1",
      notes: "First order",
      paymentMethod: "CASH",
      items: [{ productId: "prod_1", quantity: 2, unitPrice: 250 }],
    };

    async function runSaleWithIdempotency(input) {
      return await executeIdempotentSaleCreation({
        businessId: input.businessId,
        idempotencyKey: input.idempotencyKey,
        findExistingPreTx: async (marker) =>
          await mockDb.sale.findFirst({
            where: { businessId: input.businessId, notes: { contains: marker } },
          }),
        runInTransaction: async (marker) =>
          await mockDb.$transaction(async (tx) => {
            if (marker) {
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${marker}))`;
              const existingInTx = await tx.sale.findFirst({
                where: { businessId: input.businessId, notes: { contains: marker } },
              });
              if (existingInTx) {
                return { sale: existingInTx, isIdempotentReplay: true };
              }
            }
            const finalNote = marker ? `${input.notes} ${marker}` : input.notes;
            const sale = await tx.sale.create({
              data: {
                businessId: input.businessId,
                notes: finalNote,
                saleItems: { create: input.items },
              },
            });
            await tx.batchItem.updateMany({
              data: { quantityRemaining: { decrement: 2 } },
            });
            await tx.inventoryTransaction.create({
              data: { businessId: input.businessId, saleId: sale.id, quantity: 2 },
            });
            return { sale, isIdempotentReplay: false };
          }),
        runPostCommitSideEffects: async (sale) => {
          await deps.notify({ entityId: sale.id, type: "SALE_COMPLETED" });
          deps.emitEvent({ entityId: sale.id, eventType: "SALE_COMPLETED" });
          await deps.audit({ action: "SALE_CREATED", entityId: sale.id });
        },
      });
    }

    // 1. Initial sale execution
    const firstResult = await runSaleWithIdempotency(saleInput);
    assert.equal(firstResult.id, "sale_1");
    assert.equal(batchStockRemaining, 8, "Stock must decrement by 2 on initial sale");
    assert.equal(salesTable.length, 1);
    assert.equal(invTxns.length, 1);
    assert.equal(auditLogs.length, 1, "Exactly 1 SALE_CREATED audit log on initial sale");

    // 2. Concurrent replay that misses pre-tx check and hits in-tx advisory lock check
    simulateConcurrentInTxHit = true;
    const concurrentReplayResult = await runSaleWithIdempotency(saleInput);
    assert.equal(concurrentReplayResult.id, "sale_1");
    assert.equal(concurrentReplayResult.idempotentReplay, true);
    assert.equal(batchStockRemaining, 8, "Stock MUST NOT decrement again on concurrent replay");
    assert.equal(salesTable.length, 1, "No duplicate sale row created");
    assert.equal(invTxns.length, 1, "No duplicate inventory transaction created");
    assert.equal(auditLogs.length, 1, "No duplicate SALE_CREATED audit log emitted on concurrent replay");
    assert.equal(notifications.length, 1, "No duplicate notification emitted on concurrent replay");

    // 3. Subsequent pre-tx replay
    simulateConcurrentInTxHit = false;
    const preTxReplayResult = await runSaleWithIdempotency(saleInput);
    assert.equal(preTxReplayResult.id, "sale_1");
    assert.equal(preTxReplayResult.idempotentReplay, true);
    assert.equal(auditLogs.length, 1);
  });
});

// ============================================================================
// CONDITION 3 (DEF-03): SALE AUTHORIZATION & ACTIVE DEBT PAYMENT CHECKS
// ============================================================================
describe("Condition 3 (DEF-03) — Sale Edit & Cancellation Authorization and Multi-Sale Debt Checks", () => {
  function createMockSaleEnv(overrides = {}) {
    const state = {
      sale: {
        id: "sale_100",
        businessId: "biz_avencia",
        creatorId: "worker_ama",
        customerId: "cust_1",
        status: "PARTIAL",
        paymentStatus: "PARTIAL",
        totalAmount: { toNumber: () => 500 },
        amountPaid: { toNumber: () => 200 },
        balanceDue: { toNumber: () => 300 },
        notes: "Initial note [idemp:sale_idemp_orig_100]",
        dueDate: new Date("2026-12-01"),
        createdAt: new Date(Date.now() - 5 * 60 * 1000), // 5 minutes ago
        editHistory: [],
        debtPayments: [],
        cancellationRequest: null,
        ...overrides.sale,
      },
      debtPayments: overrides.debtPayments || [],
      customers: overrides.customers || [{ id: "cust_1", businessId: "biz_avencia" }],
    };

    const db = {
      debtPayment: {
        findMany: async ({ where }) =>
          state.debtPayments.filter((dp) => dp.businessId === where.businessId),
      },
      customer: {
        findFirst: async ({ where }) =>
          state.customers.find((c) => c.id === where.id && c.businessId === where.businessId) || null,
      },
    };

    return { state, db };
  }

  it("3.1 Blocks editing or requesting cancellation across business boundaries", async () => {
    const { state, db } = createMockSaleEnv();

    await assert.rejects(
      () =>
        validateSaleEditAuthorization({
          db,
          sale: state.sale,
          businessId: "biz_other_tenant",
          editor: { id: "worker_ama", role: "WORKER" },
        }),
      /Sale record not found/
    );

    assert.throws(
      () =>
        validateSaleCancellationRequestAuthorization({
          sale: state.sale,
          businessId: "biz_other_tenant",
          requester: { id: "worker_ama", role: "WORKER" },
          reason: "Cross-tenant cancel",
        }),
      /Sale record not found/
    );
  });

  it("3.2 Blocks Worker B from editing or requesting cancellation for Worker A's sale", async () => {
    const { state, db } = createMockSaleEnv();

    await assert.rejects(
      () =>
        validateSaleEditAuthorization({
          db,
          sale: state.sale,
          businessId: "biz_avencia",
          editor: { id: "worker_kofi", role: "WORKER" },
        }),
      /Unauthorized: You can only edit sales that you created/
    );

    assert.throws(
      () =>
        validateSaleCancellationRequestAuthorization({
          sale: state.sale,
          businessId: "biz_avencia",
          requester: { id: "worker_kofi", role: "WORKER" },
          reason: "Trying to cancel Ama's sale",
        }),
      /Unauthorized: Workers can only request cancellation for sales that they created/
    );
  });

  it("3.3 Detects multi-sale FIFO active debt payments (where saleId is null) and blocks worker sale edits", async () => {
    const { state, db } = createMockSaleEnv({
      debtPayments: [
        {
          id: "dp_fifo_1",
          businessId: "biz_avencia",
          customerId: "cust_1",
          saleId: null, // Multi-sale FIFO lump-sum payment has saleId = null
          amount: { toNumber: () => 200 },
          notes: "Lump sum debt payment",
          allocationBreakdown: [
            { saleId: "sale_099", amountApplied: 120 },
            { saleId: "sale_100", amountApplied: 80 },
          ],
        },
      ],
    });

    await assert.rejects(
      () =>
        validateSaleEditAuthorization({
          db,
          sale: state.sale,
          businessId: "biz_avencia",
          editor: { id: "worker_ama", role: "WORKER" },
        }),
      /payment transactions have already been recorded against it/
    );
  });

  it("3.4 Allows worker sale edit within 30m after a debt payment has been reversed, and preserves [idemp:<key>] marker", async () => {
    const { state, db } = createMockSaleEnv({
      debtPayments: [
        {
          id: "dp_reversed_1",
          businessId: "biz_avencia",
          customerId: "cust_1",
          saleId: "sale_100",
          amount: { toNumber: () => 0 },
          notes: "[REVERSED 2026-11-27: Entered on wrong customer | Original: GH₵100.00]",
          allocationBreakdown: {
            reversed: true,
            originalAmount: 100,
          },
        },
      ],
    });

    const hasActive = await hasActiveDebtPaymentsForSale(
      db,
      "biz_avencia",
      "sale_100",
      "cust_1"
    );
    assert.equal(hasActive, false, "Reversed debt payment must not count as active");

    const authResult = await validateSaleEditAuthorization({
      db,
      sale: state.sale,
      businessId: "biz_avencia",
      editor: { id: "worker_ama", role: "WORKER" },
    });
    assert.equal(authResult.hasActiveDebts, false);

    const previousSnapshotNotes = stripIdempotencyMarker(state.sale.notes);
    const updatedDbNotes = mergeNotesPreservingIdempotencyMarker(
      state.sale.notes,
      "Updated delivery note after payment reversal"
    );

    assert.equal(
      updatedDbNotes,
      "Updated delivery note after payment reversal [idemp:sale_idemp_orig_100]",
      "editSale must preserve the [idemp:<key>] marker in database notes"
    );
    assert.equal(
      previousSnapshotNotes,
      "Initial note",
      "Edit history must store clean user-facing previous notes without internal idempotency marker"
    );
  });
});

// ============================================================================
// CONDITION 4 (DEF-04): WORKER MOBILE POS PRICING, DISCOUNT & RECEIPT INTEGRITY
// ============================================================================
describe("Condition 4 (DEF-04) — Worker Mobile POS Pricing & Server-Confirmed Receipts", () => {
  it("4.1 Restricts unit-price editing for WORKER while allowing validated discounts for both OWNER and WORKER", () => {
    assert.equal(canUserEditPriceOrDiscount("WORKER"), false);
    assert.equal(canUserEditPriceOrDiscount(null), false);
    assert.equal(canUserEditPriceOrDiscount(undefined), false);
    assert.equal(canUserEditPriceOrDiscount("OWNER"), true);

    // Worker attempting to change unit price from 450 to 300 gets authoritative 450
    assert.equal(
      resolveAuthoritativeCartUnitPrice({
        requestedPrice: 300,
        configuredSellingPrice: 450,
        userRole: "WORKER",
      }),
      450
    );

    // Owner changing unit price from 450 to 400 is permitted
    assert.equal(
      resolveAuthoritativeCartUnitPrice({
        requestedPrice: 400,
        configuredSellingPrice: 450,
        userRole: "OWNER",
      }),
      400
    );

    // Worker applying a valid 50 GHS discount is permitted (negative/anonymous still 0)
    assert.equal(
      resolveAuthoritativeDiscount({
        requestedDiscount: 50,
        userRole: "WORKER",
      }),
      50
    );
    assert.equal(
      resolveAuthoritativeDiscount({
        requestedDiscount: -10,
        userRole: "WORKER",
      }),
      0
    );
    assert.equal(
      resolveAuthoritativeDiscount({
        requestedDiscount: 50,
        userRole: null,
      }),
      0
    );

    // Owner applying a 50 GHS discount is permitted
    assert.equal(
      resolveAuthoritativeDiscount({
        requestedDiscount: "50",
        userRole: "OWNER",
      }),
      50
    );
  });

  it("4.2 Reconciles success screen and WhatsApp receipt strictly from server-confirmed sale values", () => {
    // Even if client cart had stale/manipulated price (e.g. 100), server response has authoritative 450
    const fallbackCart = [
      {
        product: { id: "prod_br540", name: "Baccarat Rouge 540", sellingPrice: 450 },
        quantity: 2,
        unitPrice: 100, // stale/manipulated client price
      },
    ];

    // Server returned two FIFO batch allocations for the 2 units at authoritative unitPrice 450
    const serverSale = {
      id: "sale_srv_99001122",
      subtotal: 900,
      discount: 0,
      totalAmount: 900,
      amountPaid: 500,
      balanceDue: 400,
      paymentMethod: "MOBILE_MONEY",
      paymentStatus: "PARTIAL",
      customer: { name: "Kwame Mensah", phone: "0244123456" },
      saleItems: [
        {
          productId: "prod_br540",
          product: { name: "Baccarat Rouge 540" },
          quantity: 1,
          unitPrice: 450,
          revenue: 450,
        },
        {
          productId: "prod_br540",
          product: { name: "Baccarat Rouge 540" },
          quantity: 1,
          unitPrice: 450,
          revenue: 450,
        },
      ],
    };

    const confirmed = buildServerConfirmedSaleReceipt({
      serverSale,
      fallbackCart,
      fallbackPaymentMethod: "CASH",
    });

    assert.equal(confirmed.subtotal, 900);
    assert.equal(confirmed.discount, 0);
    assert.equal(confirmed.total, 900, "Receipt total must equal server-confirmed 900, not client 200");
    assert.equal(confirmed.amountPaid, 500);
    assert.equal(confirmed.balanceDue, 400);
    assert.equal(confirmed.paymentMethod, "MOBILE_MONEY");
    assert.equal(confirmed.items.length, 1, "FIFO batch splits for same product are grouped cleanly for receipt");
    assert.equal(confirmed.items[0].quantity, 2);
    assert.equal(confirmed.items[0].unitPrice, 450);
    assert.equal(confirmed.items[0].revenue, 900);
  });
});

// ============================================================================
// CONDITION 5 (DEF-05): DESTRUCTIVE RESTORATION SCRIPT QUARANTINE & PROD BLOCK
// ============================================================================
describe("Condition 5 (DEF-05) — Destructive Restoration Script Quarantine & Production Block", () => {
  const neonProdUrl =
    "postgresql://neondb_owner:secret@ep-frosty-hall-a5xyz-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require";

  it("5.1 Detects Neon and remote hosts accurately as production/cloud targets", () => {
    const host = parseDatabaseHost(neonProdUrl);
    assert.equal(host, "ep-frosty-hall-a5xyz-pooler.us-east-2.aws.neon.tech");
    assert.equal(isProductionOrCloudHost(host), true);
    assert.equal(isProductionOrCloudHost("localhost"), false);
    assert.equal(isProductionOrCloudHost("127.0.0.1"), false);
  });

  it("5.2 Blocks ordinary invocation and --confirm invocation immediately due to default quarantine", () => {
    // Ordinary invocation without flags
    assert.throws(
      () => validateRestorationTarget({ databaseUrl: neonProdUrl, confirm: false }),
      /\[QUARANTINED\]/
    );

    // Invocation with --confirm alone is STILL blocked by quarantine
    assert.throws(
      () =>
        validateRestorationTarget({
          databaseUrl: neonProdUrl,
          confirm: true,
          businessId: "biz_default_avencia",
          targetHost: "ep-frosty-hall-a5xyz-pooler.us-east-2.aws.neon.tech",
        }),
      /\[QUARANTINED\]/
    );
  });

  it("5.3 Blocks unscoped deletion (missing --business-id) and mismatched --target-host even when quarantine is overridden", () => {
    // Missing targetHost verification
    assert.throws(
      () =>
        validateRestorationTarget({
          databaseUrl: "postgresql://postgres:postgres@localhost:5432/avencia_test",
          confirm: true,
          businessId: "biz_test",
          targetHost: null,
          quarantineOverride: QUARANTINE_OVERRIDE_PHRASE,
        }),
      /Explicit --target-host verification failed/
    );

    // Missing businessId scope
    assert.throws(
      () =>
        validateRestorationTarget({
          databaseUrl: "postgresql://postgres:postgres@localhost:5432/avencia_test",
          confirm: true,
          businessId: "",
          targetHost: "localhost",
          quarantineOverride: QUARANTINE_OVERRIDE_PHRASE,
        }),
      /Missing --business-id/
    );
  });

  it("5.4 Unconditionally blocks Neon production database even if quarantine override, --confirm, --business-id, and --target-host are supplied", () => {
    assert.throws(
      () =>
        validateRestorationTarget({
          databaseUrl: neonProdUrl,
          confirm: true,
          businessId: "biz_default_avencia",
          targetHost: "ep-frosty-hall-a5xyz-pooler.us-east-2.aws.neon.tech",
          quarantineOverride: QUARANTINE_OVERRIDE_PHRASE,
        }),
      /\[PRODUCTION BLOCK\]/
    );
  });
});
