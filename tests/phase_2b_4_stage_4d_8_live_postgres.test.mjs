import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

const require = createRequire(import.meta.url);
const ts = require("D:/Projects/Avencia Project/node_modules/typescript");

const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");

// Resolve @/* -> src/*, extensionless relative TS imports, and @prisma/client -> generated Prisma client
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, "src", specifier.slice(2));
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts"), target]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL ? path.dirname(fileURLToPath(context.parentURL)) : REPO_ROOT;
      const target = path.resolve(parentDir, specifier);
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".ts") || url.endsWith(".tsx")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
        fileName: fileURLToPath(url),
      });
      return {
        format: "module",
        shortCircuit: true,
        source: transpiled.outputText,
      };
    }
    return nextLoad(url, context);
  },
});

if (
  !process.env.DATABASE_URL ||
  !process.env.DATABASE_URL.includes("127.0.0.1:55432") ||
  !process.env.DATABASE_URL.includes("avencia_stage_4d_8_test")
) {
  throw new Error(
    "SAFETY STOP: Requires disposable local DATABASE_URL targeting 127.0.0.1:55432/avencia_stage_4d_8_test."
  );
}

const { PrismaClient } = require(PRISMA_CLIENT_ENTRY);

const c1 = new PrismaClient();
const c2 = new PrismaClient();
const RUN_TAG = `s4d8_${Date.now().toString(36)}`;
const SYNTHETIC_BIZ_IDS = new Set();

function createBarrier(count) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived >= count) release();
    await gate;
  };
}

async function syntheticCutoverGate(businessId) {
  if (SYNTHETIC_BIZ_IDS.has(businessId)) {
    return { eligible: true, cutoverDate: new Date("2026-11-28T00:00:00Z") };
  }
  return { eligible: false, reason: "ERR_CUTOVER_NOT_APPROVED" };
}

let txSeq = 5000;
async function pgCreateFinancialEvent(input, tx) {
  const existing = await tx.financialEvent.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return Object.assign(existing, { isIdempotentReplay: true });
  }
  return await tx.financialEvent.create({
    data: {
      businessId: input.businessId,
      eventType: input.eventType,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      eventSequence: input.eventSequence ?? 1,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata || {},
    },
  });
}

async function pgCreateJournalTransaction(input, tx) {
  const { acquireFailClosedAdvisoryLock } = await import("../src/lib/inventory/locking.ts");
  const { parseDecimalToPesewasStrict } = await import("../src/lib/financial/pesewa.ts");
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);

  let dr = 0n;
  let cr = 0n;
  for (const l of input.lines) {
    dr += parseDecimalToPesewasStrict(String(l.debit || 0));
    cr += parseDecimalToPesewasStrict(String(l.credit || 0));
  }
  if (dr !== cr || dr <= 0n) {
    throw new Error(`UNBALANCED_JOURNAL: dr=${dr} cr=${cr}`);
  }

  txSeq += 1;
  const txn = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-${RUN_TAG}-${txSeq}`,
      transactionDate: new Date(),
      eventId: input.eventId || null,
      description: input.description,
      status: "DRAFT",
    },
  });

  await tx.journalEntry.createMany({
    data: input.lines.map((l, idx) => ({
      transactionId: txn.id,
      businessId: input.businessId,
      accountId: l.accountId,
      debit: l.debit,
      credit: l.credit,
      lineNumber: idx + 1,
      description: l.description || null,
    })),
  });

  return await tx.journalTransaction.update({
    where: { id: txn.id },
    data: { status: "POSTED", postedAt: new Date() },
  });
}

async function pgReverseJournalTransaction(input, tx) {
  const { acquireFailClosedAdvisoryLock } = await import("../src/lib/inventory/locking.ts");
  await acquireFailClosedAdvisoryLock(tx, `txn_seq:${input.businessId}`);

  const orig = await tx.journalTransaction.findUniqueOrThrow({
    where: { id: input.transactionId },
    include: { entries: { orderBy: { lineNumber: "asc" } } },
  });

  txSeq += 1;
  const draftRev = await tx.journalTransaction.create({
    data: {
      businessId: input.businessId,
      transactionNumber: `JRN-REV-${RUN_TAG}-${txSeq}`,
      transactionDate: new Date(),
      description: `REVERSAL of ${orig.transactionNumber}: ${input.reason}`,
      status: "DRAFT",
    },
  });

  await tx.journalEntry.createMany({
    data: orig.entries.map((e, idx) => ({
      transactionId: draftRev.id,
      businessId: input.businessId,
      accountId: e.accountId,
      debit: e.credit,
      credit: e.debit,
      lineNumber: idx + 1,
      description: `Reversal: ${input.reason}`,
    })),
  });

  const revTxn = await tx.journalTransaction.update({
    where: { id: draftRev.id },
    data: { status: "POSTED", postedAt: new Date() },
  });

  const revLink = await tx.journalReversal.create({
    data: {
      businessId: input.businessId,
      originalTransactionId: orig.id,
      reversalTransactionId: revTxn.id,
      reason: input.reason,
      reversedById: input.reversedById || null,
    },
  });

  return { originalTransaction: orig, reversalTransaction: revTxn, reversalLink: revLink };
}

test("Stage 4D.8 Live PostgreSQL — Full Landed-Cost Lifecycle, Concurrency, Rollback & Register Reconciliation", async (t) => {
  const locking = await import("../src/lib/inventory/locking.ts");
  const pesewa = await import("../src/lib/financial/pesewa.ts");
  const fifo = await import("../src/lib/inventory/fifo.ts");
  const clsMod = await import("../src/lib/services/landed-cost-classification.ts");
  const allocMod = await import("../src/lib/services/landed-cost-allocation.ts");
  const revMod = await import("../src/lib/services/landed-cost-reversal.ts");
  const regMod = await import("../src/lib/services/landed-cost-register.ts");
  const supFinCore = await import("../src/lib/services/supplier-finance-core.ts");

  const clsDeps = {
    ensureDefaultBusiness: async () => ({}),
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierInvoiceLineLocks: locking.acquireSupplierInvoiceLineLocks,
    acquireInboundShipmentLocks: locking.acquireInboundShipmentLocks,
  };

  const allocDeps = {
    ensureDefaultBusiness: async () => ({}),
    checkPostingCutoverEligibility: syntheticCutoverGate,
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierInvoiceLineLocks: locking.acquireSupplierInvoiceLineLocks,
    acquireInboundShipmentLocks: locking.acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks: locking.acquireInboundShipmentItemLocks,
    acquireBatchShipmentReceiptLocks: locking.acquireBatchShipmentReceiptLocks,
    acquireBatchShipmentReceiptItemLocks: locking.acquireBatchShipmentReceiptItemLocks,
    acquireInventoryLocks: locking.acquireInventoryLocks,
    sortDeterministicIds: locking.sortDeterministicIds,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
  };

  const supDeps = {
    ensureDefaultBusiness: async () => ({}),
    checkPostingCutoverEligibility: syntheticCutoverGate,
    acquireFailClosedAdvisoryLock: locking.acquireFailClosedAdvisoryLock,
    acquireSupplierInvoiceLocks: locking.acquireSupplierInvoiceLocks,
    acquireSupplierPaymentLocks: locking.acquireSupplierPaymentLocks,
    acquireInventoryLocks: locking.acquireInventoryLocks,
    sortDeterministicIds: locking.sortDeterministicIds,
    parseDecimalToPesewasStrict: pesewa.parseDecimalToPesewasStrict,
    formatPesewasToDecimalString: pesewa.formatPesewasToDecimalString,
    createFinancialEvent: pgCreateFinancialEvent,
    createJournalTransaction: pgCreateJournalTransaction,
    reverseJournalTransaction: pgReverseJournalTransaction,
  };

  // Seed isolated synthetic business + COA (1310, 1390, 2110, 2120)
  const owner = await c1.user.create({
    data: {
      name: `Owner ${RUN_TAG}`,
      email: `owner_${RUN_TAG}@test.local`,
      passwordHash: "synthetic_hash",
      role: "OWNER",
    },
  });

  const biz = await c1.business.create({
    data: {
      name: `Avencia 4D8 ${RUN_TAG}`,
      ownerId: owner.id,
      currency: "GHS",
    },
  });
  SYNTHETIC_BIZ_IDS.add(biz.id);

  await c1.account.createMany({
    data: [
      { businessId: biz.id, code: "1310", name: "Merchandise Inventory", category: "ASSET", normalBalance: "DEBIT" },
      { businessId: biz.id, code: "1390", name: "Landed Cost Clearing", category: "ASSET", normalBalance: "DEBIT" },
      { businessId: biz.id, code: "2110", name: "Accounts Payable", category: "LIABILITY", normalBalance: "CREDIT" },
      { businessId: biz.id, code: "2120", name: "GRNI", category: "LIABILITY", normalBalance: "CREDIT" },
    ],
  });

  const supplier = await c1.supplier.create({
    data: { businessId: biz.id, name: `Freight Co ${RUN_TAG}` },
  });

  const product = await c1.product.create({
    data: {
      businessId: biz.id,
      name: `Oud 100ml ${RUN_TAG}`,
      sku: `SKU-${RUN_TAG}`,
      sellingPrice: "250.00",
      defaultCostPrice: "100.00",
    },
  });

  // Shipment with frozen denominator D = 100 units
  const shipment = await c1.inboundShipment.create({
    data: {
      businessId: biz.id,
      shipmentNumber: `SHP-${RUN_TAG}`,
      supplierId: supplier.id,
      status: "PARTIALLY_RECEIVED",
      expectedTotalUnits: 100,
      physicallyReceivedUnits: 40,
      inventoryPostedUnits: 40,
      isScopeFrozen: true,
    },
  });

  const { shipItem1, batchItem1 } = await c1.$transaction(async (tx) => {
    const si1 = await tx.inboundShipmentItem.create({
      data: {
        shipmentId: shipment.id,
        lineNumber: 1,
        productId: product.id,
        expectedUnits: 60,
        physicallyReceivedUnits: 40,
        inventoryPostedUnits: 40,
        agreedPoUnitCostPesewas: 10_000n,
        valuationStatus: "VALUED",
      },
    });

    await tx.inboundShipmentItem.create({
      data: {
        shipmentId: shipment.id,
        lineNumber: 2,
        productId: product.id,
        expectedUnits: 40,
        physicallyReceivedUnits: 0,
        inventoryPostedUnits: 0,
        agreedPoUnitCostPesewas: 10_000n,
        valuationStatus: "VALUED",
      },
    });

    const b1 = await tx.batch.create({
      data: {
        businessId: biz.id,
        supplierId: supplier.id,
        shipmentItemId: si1.id,
        reference: `B1-${RUN_TAG}`,
        purchaseDate: new Date("2026-11-28T00:00:00Z"),
        status: "ACTIVE",
        purchaseCost: "4000.00",
        additionalCosts: "0.00",
        totalInvestment: "4000.00",
        hasCommencedSales: false,
        salesHistoryStatus: "VERIFIED_UNSOLD",
      },
    });

    const bi1 = await tx.batchItem.create({
      data: {
        batchId: b1.id,
        productId: product.id,
        quantityPurchased: 40,
        quantityRemaining: 40,
        unitCost: "100.00",
        totalCost: "4000.00",
        totalCostPesewas: 400_000n,
        remainingCostPesewas: 400_000n,
      },
    });

    const r1 = await tx.batchShipmentReceipt.create({
      data: {
        businessId: biz.id,
        shipmentId: shipment.id,
        receiptNumber: `RCPT1-${RUN_TAG}`,
        status: "POSTED",
        idempotencyKey: `rcpt1_${RUN_TAG}`,
      },
    });

    await tx.batchShipmentReceiptItem.create({
      data: {
        receiptId: r1.id,
        shipmentItemId: si1.id,
        acceptedUnits: 40,
        valuationStatus: "POSTED",
        agreedPoUnitCostPesewas: 10_000n,
        totalCostPesewas: 400_000n,
        batchId: b1.id,
        batchItemId: bi1.id,
      },
    });

    return { shipItem1: si1, batchItem1: bi1 };
  });

  // Mixed invoice: Line 1 = LANDED_COST (100,000p = GH₵1,000), Line 2 = IMPORT_VAT_BLOCKED (15,000p)
  const invoice = await c1.supplierInvoice.create({
    data: {
      businessId: biz.id,
      supplierId: supplier.id,
      invoiceNumber: `INV-${RUN_TAG}`,
      invoiceDate: new Date("2026-11-28T00:00:00Z"),
      totalAmount: "1150.00",
      totalAmountPesewas: 115_000n,
      status: "DRAFT",
    },
  });

  const line1 = await c1.supplierInvoiceLine.create({
    data: {
      invoiceId: invoice.id,
      lineNumber: 1,
      description: "Ocean Freight",
      amount: "1000.00",
      amountPesewas: 100_000n,
      lineType: "LANDED_COST",
      debitAccountCode: "1390",
      postingStatus: "LINE_DRAFT",
    },
  });

  const line2 = await c1.supplierInvoiceLine.create({
    data: {
      invoiceId: invoice.id,
      lineNumber: 2,
      description: "Import VAT",
      amount: "150.00",
      amountPesewas: 15_000n,
      lineType: "IMPORT_VAT_BLOCKED",
      debitAccountCode: "6140",
      postingStatus: "LINE_DRAFT",
    },
  });

  await t.test("1. Classification & Mixed Invoice Posting (1390 released, VAT stays blocked)", async () => {
    const cls1 = await clsMod.classifyLandedCostInvoiceLineCore(clsDeps, c1, {
      businessId: biz.id,
      invoiceLineId: line1.id,
      targetShipmentId: shipment.id,
      category: "FREIGHT_INTL",
      rationale: "Bill of lading freight",
      actorId: owner.id,
    });
    assert.equal(cls1.outcome.status, "ELIGIBLE_FOR_CAPITALIZATION");

    const cls2 = await clsMod.classifyLandedCostInvoiceLineCore(clsDeps, c1, {
      businessId: biz.id,
      invoiceLineId: line2.id,
      targetShipmentId: shipment.id,
      category: "IMPORT_VAT",
      actorId: owner.id,
    });
    assert.equal(cls2.outcome.status, "BLOCKED_IMPORT_VAT");

    const postRes = await supFinCore.postSupplierInvoiceCore(supDeps, c1, {
      businessId: biz.id,
      invoiceId: invoice.id,
      postedById: owner.id,
    });
    assert.equal(postRes.invoice.status, "PARTIALLY_POSTED");
    assert.equal(BigInt(postRes.invoice.postedAmountPesewas), 100_000n);
    assert.equal(BigInt(postRes.invoice.heldAmountPesewas), 15_000n);
  });

  let alloc1Id;
  await t.test("2. Concurrent Allocation Cap Race (2 PrismaClients) & Idempotent Replay", async () => {
    const barrier = createBarrier(2);
    const runConcurrent = async (client, key, amount) => {
      await barrier();
      return allocMod.allocateLandedCostCore(allocDeps, client, {
        businessId: biz.id,
        invoiceLineId: line1.id,
        idempotencyKey: key,
        actorId: owner.id,
        requestedAmountPesewas: amount,
      });
    };

    const [r1, r2] = await Promise.allSettled([
      runConcurrent(c1, `race_1_${RUN_TAG}`, 30_000n),
      runConcurrent(c2, `race_2_${RUN_TAG}`, 30_000n),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1, "Exactly one concurrent allocation should succeed");
    assert.equal(rejected.length, 1, "Second concurrent allocation must fail closed");

    alloc1Id = fulfilled[0].value.allocations[0].id;
    const winnerKey = fulfilled[0].value.allocations[0].idempotencyKey.split(":")[0];

    // Idempotent replay with same key & amount
    const replay = await allocMod.allocateLandedCostCore(allocDeps, c1, {
      businessId: biz.id,
      invoiceLineId: line1.id,
      idempotencyKey: winnerKey,
      actorId: owner.id,
      requestedAmountPesewas: 30_000n,
    });
    assert.equal(replay.status, "IDEMPOTENT_REPLAY");

    // Idempotency conflict with mismatched amount
    await assert.rejects(
      allocMod.allocateLandedCostCore(allocDeps, c1, {
        businessId: biz.id,
        invoiceLineId: line1.id,
        idempotencyKey: winnerKey,
        actorId: owner.id,
        requestedAmountPesewas: 25_000n,
      }),
      /ERR_IDEMPOTENCY_CONFLICT/
    );

    const biAfter = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItem1.id } });
    assert.equal(biAfter.totalCostPesewas, 430_000n);
    assert.equal(biAfter.remainingCostPesewas, 430_000n);
  });

  await t.test("3. Invoice Reversal Blocked While Allocated, Partial Reversal Blocked, Full Reversal & Rollback", async () => {
    // Supplier invoice reversal must fail while active allocation exists
    await assert.rejects(
      supFinCore.reverseSupplierInvoiceCore(supDeps, c1, {
        businessId: biz.id,
        invoiceId: invoice.id,
        reason: "Attempt premature reversal",
        reversedById: owner.id,
      }),
      /ERR_UNREVERSED_LANDED_COST_ALLOCATIONS/
    );

    // Partial reversal blocked per Stage 4D.7
    await assert.rejects(
      revMod.reverseLandedCostAllocationCore(allocDeps, c1, {
        businessId: biz.id,
        allocationId: alloc1Id,
        reversedAmountPesewas: 10_000n,
        reason: "Partial test",
        idempotencyKey: `rev_partial_${RUN_TAG}`,
        actorId: owner.id,
      }),
      /ERR_PARTIAL_REVERSAL_UNSUPPORTED/
    );

    // Failure injection inside journal creation -> full rollback
    const failingDeps = {
      ...allocDeps,
      createJournalTransaction: async () => {
        throw new Error("INJECTED_JOURNAL_FAILURE");
      },
    };
    await assert.rejects(
      revMod.reverseLandedCostAllocationCore(failingDeps, c1, {
        businessId: biz.id,
        allocationId: alloc1Id,
        reason: "Should rollback",
        idempotencyKey: `rev_fail_${RUN_TAG}`,
        actorId: owner.id,
      }),
      /INJECTED_JOURNAL_FAILURE/
    );

    // Verify allocation still ALLOCATED and BatchItem untouched
    const allocStillActive = await c1.landedCostAllocation.findUniqueOrThrow({ where: { id: alloc1Id } });
    assert.equal(allocStillActive.status, "ALLOCATED");

    // Full reversal succeeds
    const revRes = await revMod.reverseLandedCostAllocationCore(allocDeps, c1, {
      businessId: biz.id,
      allocationId: alloc1Id,
      reason: "Confirmed full reversal",
      idempotencyKey: `rev_full_${RUN_TAG}`,
      actorId: owner.id,
    });
    assert.equal(revRes.status, "REVERSED");
    assert.equal(revRes.reversedAmountPesewas, 30_000n);

    const biRestored = await c1.batchItem.findUniqueOrThrow({ where: { id: batchItem1.id } });
    assert.equal(biRestored.totalCostPesewas, 400_000n);
    assert.equal(biRestored.remainingCostPesewas, 400_000n);
  });

  await t.test("4. Re-Allocation, Atomic Correction & Clearing Register vs Live GL 1390 Reconciliation", async () => {
    // Re-allocate 40_000n (full Cap(40))
    const reAlloc = await allocMod.allocateLandedCostCore(allocDeps, c1, {
      businessId: biz.id,
      invoiceLineId: line1.id,
      idempotencyKey: `realloc_${RUN_TAG}`,
      actorId: owner.id,
      requestedAmountPesewas: 40_000n,
    });
    assert.equal(reAlloc.status, "ALLOCATED");
    const alloc2Id = reAlloc.allocations[0].id;

    // Atomic correction: reverse alloc2 (40_000n) and re-allocate 35_000n
    const corrRes = await revMod.correctLandedCostAllocationCore(allocDeps, c1, {
      businessId: biz.id,
      sourceAllocationId: alloc2Id,
      requestedAmountPesewas: 35_000n,
      reason: "Adjust to 350 GHS",
      idempotencyKey: `corr_${RUN_TAG}`,
      actorId: owner.id,
    });
    assert.equal(corrRes.status, "CORRECTED");
    assert.equal(corrRes.reversedAmountPesewas, 40_000n);
    assert.equal(corrRes.allocatedAmountPesewas, 35_000n);

    // Register reconciliation against live DB & GL 1390
    const register = await regMod.getLandedCostClearingRegisterCore(
      { ensureDefaultBusiness: async () => ({}) },
      c1,
      { businessId: biz.id }
    );
    assert.equal(register.summary.exceptionCount, 0);
    assert.equal(register.summary.totalPosted1390Pesewas, 100_000n);
    assert.equal(register.summary.totalGrossAllocatedPesewas, 105_000n); // 30k + 40k + 35k
    assert.equal(register.summary.totalReversedPesewas, 70_000n); // 30k + 40k
    assert.equal(register.summary.totalNetAllocatedPesewas, 35_000n);
    assert.equal(register.summary.totalOutstanding1390Pesewas, 65_000n);

    // Direct SQL/Prisma GL 1390 balance check
    const acct1390 = await c1.account.findFirstOrThrow({
      where: { businessId: biz.id, code: "1390" },
    });
    const entries1390 = await c1.journalEntry.findMany({
      where: { businessId: biz.id, accountId: acct1390.id },
    });
    let gl1390NetPesewas = 0n;
    for (const e of entries1390) {
      gl1390NetPesewas +=
        pesewa.parseDecimalToPesewasStrict(String(e.debit)) -
        pesewa.parseDecimalToPesewasStrict(String(e.credit));
    }
    assert.equal(gl1390NetPesewas, register.summary.totalOutstanding1390Pesewas);
  });

  await t.test("5. Exact FIFO Pesewa Conservation (10_001n across 3 units)", () => {
    let remQty = 3;
    let remCost = 10_001n;
    const consumed = [];
    for (let i = 0; i < 3; i++) {
      const r = fifo.consumeBatchItemCostPesewas({
        quantityRemaining: remQty,
        remainingCostPesewas: remCost,
        deductQuantity: 1,
      });
      consumed.push(r.consumedCostPesewas);
      remCost = r.nextRemainingCostPesewas;
      remQty -= 1;
    }
    assert.deepEqual(consumed, [3_333n, 3_334n, 3_334n]);
    assert.equal(remCost, 0n);
  });

  t.after(async () => {
    await c1.$disconnect();
    await c2.$disconnect();
  });
});
