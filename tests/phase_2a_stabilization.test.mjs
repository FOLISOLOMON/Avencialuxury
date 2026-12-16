/**
 * AVENCIA 2.0 — PHASE 2A STABILIZATION VERIFICATION TEST SUITE
 *
 * Non-destructive verification tests covering:
 * - Stage 1: Security Containment (Middleware, Cron, Owner-only APIs, Server Actions, Worker Discounts, Login Rate Limiter)
 * - Stage 2: Inventory Integrity (No Phantom BATCH-DIRECT Stock, Atomic Non-Negative Stock Deduction, Active Batch Unification, Batch Cost Valuation)
 * - Stage 3: Offline POS Idempotency & Failure Recovery (Sale & Debt Idempotency Keys, Retry Cap, Recovery Controls)
 * - Stage 4: Operational Financial Record Corrections (Expense Correction/Voiding, Multi-Sale Debt Payment Reversal, Voided-Sale Debt Integrity, Custom Report Date Filter)
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { allocateStockFIFO } from "../src/lib/inventory/fifo.ts";
import {
  extractCollectionItems,
  calculateDepositAllocations,
  buildCollectionsReport,
} from "../src/lib/calculations/collections.ts";

const ROOT = process.cwd();
function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf-8");
}

describe("Stage 1 — Security Containment & Authorization Hardening", () => {
  it("1.1 Middleware restricts public automation bypass strictly to /api/automation/cron", () => {
    const mw = readRepoFile("src/middleware.ts");
    assert.ok(
      mw.includes('pathname === "/api/automation/cron"'),
      "Middleware must only bypass auth for exact /api/automation/cron route"
    );
    assert.ok(
      !mw.includes('pathname.startsWith("/api/automation/")'),
      "Middleware must not wildcard-whitelist /api/automation/*"
    );
  });

  it("1.2 /api/automation/history requires OWNER authentication", () => {
    const historyRoute = readRepoFile("src/app/api/automation/history/route.ts");
    assert.ok(
      historyRoute.includes('requireAuth(request, { allowedRoles: ["OWNER"] })'),
      "/api/automation/history must enforce OWNER role authorization"
    );
    assert.ok(
      historyRoute.includes("if (errorResponse) return errorResponse;"),
      "/api/automation/history must return errorResponse when unauthorized"
    );
  });

  it("1.3 /api/automation/cron removes spoofable x-vercel-cron trust and fails closed", () => {
    const cronRoute = readRepoFile("src/app/api/automation/cron/route.ts");
    assert.ok(
      !cronRoute.includes('req.headers.get("x-vercel-cron")'),
      "Cron route must not trust spoofable x-vercel-cron header"
    );
    assert.ok(
      cronRoute.includes("crypto.timingSafeEqual"),
      "Cron route must use timing-safe secret comparison"
    );
    assert.ok(
      /if\s*\(!cronSecret\)\s*\{\s*return\s+false;\s*\}/.test(cronRoute),
      "Cron route must fail closed when CRON_SECRET is missing"
    );
  });

  it("1.4 Owner-only batch, supplier, push-device, and push-test routes enforce OWNER role", () => {
    const ownerRoutes = [
      "src/app/api/batches/[id]/route.ts",
      "src/app/api/batches/[id]/items/route.ts",
      "src/app/api/batches/[id]/close/route.ts",
      "src/app/api/suppliers/[id]/route.ts",
      "src/app/api/push/devices/route.ts",
      "src/app/api/push/test/route.ts",
    ];

    for (const routePath of ownerRoutes) {
      const content = readRepoFile(routePath);
      assert.ok(
        content.includes('allowedRoles: ["OWNER"]'),
        `${routePath} must enforce allowedRoles: ["OWNER"]`
      );
      assert.ok(
        content.includes("if (errorResponse) return errorResponse;"),
        `${routePath} must return errorResponse on auth failure`
      );
    }
  });

  it("1.5 Notifications, Push subscribe/unsubscribe, WhatsApp remind, Profile, and Barcode routes enforce requireAuth", () => {
    const authRoutes = [
      "src/app/api/notifications/route.ts",
      "src/app/api/notifications/unread-count/route.ts",
      "src/app/api/notifications/read-all/route.ts",
      "src/app/api/notifications/[id]/route.ts",
      "src/app/api/notifications/[id]/read/route.ts",
      "src/app/api/push/subscribe/route.ts",
      "src/app/api/push/unsubscribe/route.ts",
      "src/app/api/push/vapid-public-key/route.ts",
      "src/app/api/whatsapp/remind/route.ts",
      "src/app/api/profile/route.ts",
      "src/app/api/products/barcode/route.ts",
    ];

    for (const routePath of authRoutes) {
      const content = readRepoFile(routePath);
      assert.ok(
        content.includes("requireAuth("),
        `${routePath} must call requireAuth()`
      );
      assert.ok(
        content.includes("if (errorResponse) return errorResponse;"),
        `${routePath} must return errorResponse when unauthenticated`
      );
    }

    const barcodeContent = readRepoFile("src/app/api/products/barcode/route.ts");
    assert.ok(
      barcodeContent.includes('if (auth!.user.role === "WORKER")'),
      "Barcode lookup must redact cost fields when called by a WORKER"
    );
  });

  it("1.6 All 8 Server Action modules enforce requireServerActionAuth()", () => {
    const actionFiles = [
      "src/lib/actions/batch-actions.ts",
      "src/lib/actions/customer-actions.ts",
      "src/lib/actions/expense-actions.ts",
      "src/lib/actions/product-actions.ts",
      "src/lib/actions/profit-actions.ts",
      "src/lib/actions/report-actions.ts",
      "src/lib/actions/sale-actions.ts",
      "src/lib/actions/savings-actions.ts",
    ];

    for (const file of actionFiles) {
      const content = readRepoFile(file);
      assert.ok(
        content.includes("requireServerActionAuth"),
        `${file} must verify session and role via requireServerActionAuth()`
      );
    }
  });

  it("1.7 Worker unit-price protection and validated non-negative discounts are enforced server-side on POST /api/sales", () => {
    const salesRoute = readRepoFile("src/app/api/sales/route.ts");
    const saleActions = readRepoFile("src/lib/actions/sale-actions.ts");

    assert.ok(
      salesRoute.includes('auth!.user.role === "WORKER"') &&
        salesRoute.includes("unitPrice = configuredSellingPrice"),
      "POST /api/sales must lock unit prices to configuredSellingPrice for WORKER sessions"
    );
    assert.ok(
      salesRoute.includes("isNaN(discount) || discount < 0"),
      "POST /api/sales must reject negative or invalid discount values"
    );
    assert.ok(
      saleActions.includes("discount: input.discount ?? 0"),
      "createSaleAction must preserve validated discounts when submitted by authorized sessions"
    );
  });

  it("1.8 Login endpoint enforces AuditLog-backed + memory rate limiting (HTTP 429)", () => {
    const loginRoute = readRepoFile("src/app/api/auth/login/route.ts");
    assert.ok(
      loginRoute.includes("isLoginRateLimited") && loginRoute.includes("status: 429"),
      "POST /api/auth/login must enforce rate limiting and return 429 Too Many Requests"
    );
    assert.ok(
      loginRoute.includes('action: "AUTH_LOGIN_FAILED"'),
      "POST /api/auth/login must record AUTH_LOGIN_FAILED in AuditLog"
    );
  });
});

describe("Stage 2 — Inventory Integrity & Stock Valuation", () => {
  it("2.1 Phantom stock creation (BATCH-DIRECT) is completely removed from createSale()", () => {
    const salesService = readRepoFile("src/lib/services/sales.ts");
    assert.ok(
      !salesService.includes("BATCH-DIRECT-"),
      "createSale() must never auto-create BATCH-DIRECT phantom stock"
    );
    assert.ok(
      salesService.includes("if (!fifoResult.isFullyAllocated)") &&
        salesService.includes("Insufficient stock for"),
      "createSale() must throw an Insufficient stock error when FIFO cannot allocate full quantity"
    );
  });

  it("2.2 FIFO stock allocation rejects or flags unfulfilled quantities accurately", () => {
    const batches = [
      {
        batchId: "b1",
        batchReference: "BATCH-01",
        unitCost: 120,
        quantityRemaining: 3,
        purchaseDate: new Date("2026-01-01"),
      },
    ];

    const outOfStockAttempt = allocateStockFIFO(batches, 5);
    assert.equal(outOfStockAttempt.isFullyAllocated, false);
    assert.equal(outOfStockAttempt.totalQuantityAllocated, 3);
    assert.equal(outOfStockAttempt.unfulfilledQuantity, 2);
  });

  it("2.3 Atomic stock deduction uses conditional updateMany (quantityRemaining >= deductQuantity)", () => {
    const salesService = readRepoFile("src/lib/services/sales.ts");
    const inventoryService = readRepoFile("src/lib/services/inventory.ts");

    assert.ok(
      salesService.includes("tx.batchItem.updateMany") &&
        salesService.includes("gte: d.deductQuantity"),
      "createSale() must use conditional updateMany with gte: deductQuantity to prevent negative stock"
    );
    assert.ok(
      inventoryService.includes("tx.batchItem.updateMany") &&
        inventoryService.includes("gte: quantity"),
      "adjustStock() must use conditional updateMany with gte: quantity for stock deductions"
    );
  });

  it("2.4 Sellable stock is unified as ACTIVE batches across Catalog, Inventory, POS, and Reports", () => {
    const salesService = readRepoFile("src/lib/services/sales.ts");
    const batchesService = readRepoFile("src/lib/services/batches.ts");
    const reportsService = readRepoFile("src/lib/services/reports.ts");
    const productsService = readRepoFile("src/lib/services/products.ts");
    const reportsPage = readRepoFile("src/app/(op)/reports/page.tsx");

    assert.ok(
      salesService.includes('status: "ACTIVE"'),
      "createSale() must only deduct stock from ACTIVE batches"
    );
    assert.ok(
      batchesService.includes("Cannot close batch") &&
        batchesService.includes("while ${totalRemaining} sellable unit(s) remain in stock"),
      "closeBatch() must block closing a batch that still has sellable stock remaining"
    );
    assert.ok(
      reportsService.includes('batch: { status: "ACTIVE" }'),
      "getProductReport() must filter batchItems by ACTIVE batches"
    );
    assert.ok(
      productsService.includes("stockCostValue"),
      "getProducts() must compute stockCostValue from active batch unit costs"
    );
    assert.ok(
      reportsPage.includes("p.stockCostValue !== undefined"),
      "/reports page must value inventory using actual batch stockCostValue"
    );
  });
});

describe("Stage 3 — Offline POS Idempotency & Failure Recovery", () => {
  it("3.1 Offline sales and debt payments transmit and enforce idempotency keys", () => {
    const mobileSync = readRepoFile("src/lib/mobile/sync.ts");
    const salesRoute = readRepoFile("src/app/api/sales/route.ts");
    const salesService = readRepoFile("src/lib/services/sales.ts");
    const debtService = readRepoFile("src/lib/services/debt.ts");

    assert.ok(
      mobileSync.includes('"X-Offline-Idempotency-Key": pendingSale.offlineId') &&
        mobileSync.includes("idempotencyKey: pendingSale.offlineId"),
      "MobileSyncManager must send idempotencyKey for offline sales"
    );
    assert.ok(
      mobileSync.includes('"X-Idempotency-Key": pendingDebt.offlineId') &&
        mobileSync.includes("idempotencyKey: pendingDebt.offlineId"),
      "MobileSyncManager must send idempotencyKey for offline debt payments"
    );
    assert.ok(
      salesRoute.includes('request.headers.get("x-offline-idempotency-key")') &&
        salesService.includes("pg_advisory_xact_lock"),
      "Sales route and service must enforce concurrency-safe idempotency"
    );
    assert.ok(
      debtService.includes("pg_advisory_xact_lock") &&
        debtService.includes("isIdempotentReplay: true"),
      "Debt service must enforce concurrency-safe idempotency inside transaction"
    );
  });

  it("3.2 Failed offline items stop infinite background retries and expose recovery controls", () => {
    const mobileSync = readRepoFile("src/lib/mobile/sync.ts");
    const syncBadge = readRepoFile("src/components/mobile/SyncStatusBadge.tsx");

    assert.ok(
      mobileSync.includes("MAX_AUTO_RETRIES = 3") &&
        mobileSync.includes("(pendingSale.retryCount || 0) >= MAX_AUTO_RETRIES"),
      "MobileSyncManager must cap automatic background retries for failed items"
    );
    assert.ok(
      syncBadge.includes("retryFailedSale") &&
        syncBadge.includes("discardPendingSale") &&
        syncBadge.includes("retryFailedDebt") &&
        syncBadge.includes("discardPendingDebt"),
      "SyncStatusBadge must expose Retry and Discard controls for failed offline items"
    );
  });
});

describe("Stage 4 — Operational Financial Record Correction & Collections Integrity", () => {
  it("4.1 Expense correction and auditable voiding are implemented and protected for OWNER", () => {
    const expenseService = readRepoFile("src/lib/services/expenses.ts");
    const expenseRoute = readRepoFile("src/app/api/expenses/route.ts");

    assert.ok(
      expenseService.includes("export async function updateExpense") &&
        expenseService.includes('action: "EXPENSE_CORRECTED"'),
      "updateExpense must update expense and log EXPENSE_CORRECTED in AuditLog"
    );
    assert.ok(
      expenseService.includes("export async function voidExpense") &&
        expenseService.includes('action: "EXPENSE_VOIDED"') &&
        expenseService.includes("amount: new Prisma.Decimal(0)"),
      "voidExpense must preserve row with amount = 0 and log EXPENSE_VOIDED in AuditLog"
    );
    assert.ok(
      expenseRoute.includes("export async function PATCH") &&
        expenseRoute.includes("export async function DELETE"),
      "/api/expenses must expose owner-only PATCH and DELETE endpoints"
    );
  });

  it("4.2 Reversed debt payments and voided-sale multi-allocations are excluded from collections", () => {
    const sales = [
      {
        id: "sale-active-1",
        saleDate: new Date("2026-11-01T10:00:00Z"),
        totalAmount: 200,
        amountPaid: 50, // After reversing a 150 debt payment, amountPaid is back to 50 upfront
        balanceDue: 150,
        paymentMethod: "CASH",
        status: "PARTIAL",
        customer: { id: "c1", name: "Ama" },
      },
      {
        id: "sale-voided-2",
        saleDate: new Date("2026-11-02T10:00:00Z"),
        totalAmount: 300,
        amountPaid: 300,
        balanceDue: 0,
        paymentMethod: "CASH",
        status: "VOIDED",
        customer: { id: "c1", name: "Ama" },
      },
    ];

    const debtPayments = [
      // 1. A reversed debt payment (amount = 0, reversed = true)
      {
        id: "dp-reversed-1",
        amount: 0,
        paymentDate: new Date("2026-11-03T12:00:00Z"),
        paymentMethod: "MOBILE_MONEY",
        notes: "[REVERSED 2026-11-04: Wrong amount | Original: GH₵150.00]",
        allocationBreakdown: {
          reversed: true,
          originalAmount: 150,
          originalAllocations: [{ saleId: "sale-active-1", amountApplied: 150 }],
        },
      },
      // 2. A multi-sale FIFO debt payment where 100 went to a sale that was later voided, and 0 to active
      {
        id: "dp-voided-alloc",
        amount: 100,
        paymentDate: new Date("2026-11-03T15:00:00Z"),
        paymentMethod: "CASH",
        saleId: null,
        allocationBreakdown: [{ saleId: "sale-voided-2", amountApplied: 100 }],
      },
    ];

    const items = extractCollectionItems(sales, debtPayments);
    assert.equal(items.length, 1, "Only the active sale initial 50 payment should remain in collections");
    assert.equal(items[0].id, "sale-active-1");
    assert.equal(items[0].amount, 50);
  });

  it("4.3 Voiding a sale checks for active debt payments before allowing void/cancellation approval", () => {
    const salesService = readRepoFile("src/lib/services/sales.ts");
    assert.ok(
      salesService.includes("hasActiveDebtPaymentsForSale") &&
        salesService.includes("Reverse the associated debt payment(s) first"),
      "voidSale() and reviewSaleCancellation() must block voiding when active debt payments exist"
    );
  });

  it("4.4 Executive reports page filters both sales and expenses on CUSTOM date range", () => {
    const reportsPage = readRepoFile("src/app/(op)/reports/page.tsx");
    assert.ok(
      reportsPage.includes("function getDateWindow(") &&
        reportsPage.includes('if (range === "CUSTOM" && customStart && customEnd)'),
      "getDateWindow() must compute custom start/end bounds for range === CUSTOM"
    );
    assert.ok(
      reportsPage.includes("getDateWindow(dateRange, customStart, customEnd)"),
      "windowRange must compute the active window via getDateWindow(dateRange, customStart, customEnd)"
    );
    assert.ok(
      reportsPage.includes("const windowSalesAll") &&
        reportsPage.includes("const windowExpensesAll") &&
        (reportsPage.match(/d >= windowRange\.start && d <= windowRange\.end/g)?.length ?? 0) >= 2,
      "Both windowSalesAll and windowExpensesAll must filter against windowRange.start and windowRange.end"
    );
  });
});
