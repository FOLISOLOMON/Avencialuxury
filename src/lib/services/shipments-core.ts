/**
 * AVENCIA 2.0 — STAGE 4B.2: INBOUND SHIPMENT & PHYSICAL RECEIPT CORE SERVICE
 *
 * Pure dependency-injected service factory so Next.js runtime (`shipments.ts`)
 * and Node.js native test runner execute the exact same TypeScript logic.
 */

export type ShipmentStatusValue =
  | "DRAFT"
  | "IN_TRANSIT"
  | "PARTIALLY_RECEIVED"
  | "FULLY_RECEIVED"
  | "CANCELLED";

export type ShipmentItemValuationStatusValue =
  | "VALUED"
  | "MISSING_PO_PRICE"
  | "MANUAL_REVIEW_REQUIRED"
  | "APPROVED_FOR_POSTING";

export type ReceiptStatusValue =
  | "PENDING_VERIFICATION"
  | "POSTED"
  | "PARTIALLY_POSTED_WITH_HELD_LINES"
  | "MANUAL_REVIEW_REQUIRED"
  | "REVERSED";

export type ReceiptLineValuationStatusValue =
  | "VALUED_READY_FOR_POSTING"
  | "POSTED"
  | "BLOCKED_MISSING_PO_PRICE"
  | "REJECTED_AT_DELIVERY"
  | "REVERSED";

export interface ShipmentLineInput {
  lineNumber: number;
  productId: string;
  expectedUnits: number;
  agreedPoUnitCost?: string | { toString(): string } | null;
}

export interface CreateInboundShipmentInput {
  businessId: string;
  shipmentNumber: string;
  supplierId?: string | null;
  status?: "DRAFT" | "IN_TRANSIT";
  notes?: string | null;
  createdById?: string | null;
  items: ShipmentLineInput[];
}

export interface AddInboundShipmentLinesInput {
  businessId: string;
  shipmentId: string;
  items: ShipmentLineInput[];
}

export interface TransitionInboundShipmentStatusInput {
  businessId: string;
  shipmentId: string;
  targetStatus: "IN_TRANSIT" | "CANCELLED";
}

export interface ReceiptLineInput {
  shipmentItemId: string;
  acceptedUnits: number;
  rejectedUnits?: number;
}

export interface RecordPhysicalReceiptInput {
  businessId: string;
  shipmentId: string;
  receiptNumber: string;
  receiptDate?: Date | string;
  idempotencyKey?: string | null;
  notes?: string | null;
  receivedById?: string | null;
  lines: ReceiptLineInput[];
}

export interface ApproveShipmentItemPoPriceInput {
  businessId: string;
  shipmentItemId: string;
  agreedPoUnitCost: string | { toString(): string };
  reviewerId: string;
  reviewReason: string;
}

export interface PostPhysicalReceiptInventoryInput {
  businessId: string;
  receiptId: string;
  postedById: string;
  idempotencyKey?: string | null;
}

export interface ShipmentsServiceDeps {
  prisma: any;
  ensureDefaultBusiness: (businessId?: string) => Promise<any>;
  parseDecimalToPesewasStrict: (
    input: string | { toString(): string },
    options?: { allowNegative?: boolean; maxMagnitudePesewas?: bigint }
  ) => bigint;
  formatPesewasToDecimalString?: (pesewas: bigint) => string;
  acquireFailClosedAdvisoryLock: (tx: any, lockKey: string) => Promise<void>;
  acquireInboundShipmentLocks: (tx: any, shipmentIds?: (string | null | undefined)[] | null) => Promise<string[]>;
  acquireInboundShipmentItemLocks: (tx: any, shipmentItemIds?: (string | null | undefined)[] | null) => Promise<string[]>;
  acquireInventoryLocks?: (
    tx: any,
    input: { productIds?: string[] | null; batchIds?: string[] | null; batchItemIds?: string[] | null }
  ) => Promise<any>;
  sortDeterministicIds: (ids?: (string | null | undefined)[] | null) => string[];
  checkPostingCutoverEligibility?: (businessId: string, client?: any) => Promise<{
    eligible: boolean;
    cutoverDate: Date | null;
    reason?: string;
  }>;
  createFinancialEvent?: (input: any, client?: any) => Promise<any>;
  createJournalTransaction?: (input: any, client?: any) => Promise<any>;
}

export function createShipmentsService(deps: ShipmentsServiceDeps) {
  const {
    prisma,
    ensureDefaultBusiness,
    parseDecimalToPesewasStrict,
    acquireFailClosedAdvisoryLock,
    acquireInboundShipmentLocks,
    acquireInboundShipmentItemLocks,
    sortDeterministicIds,
  } = deps;

  function parseOptionalPoUnitCostPesewas(
    rawCost?: string | { toString(): string } | null
  ): bigint | null {
    if (rawCost === null || rawCost === undefined) {
      return null;
    }
    if (typeof rawCost === "string" && rawCost.trim() === "") {
      return null;
    }
    const pesewas = parseDecimalToPesewasStrict(rawCost, { allowNegative: false });
    if (pesewas <= 0n) {
      throw new Error("INVALID_PO_UNIT_COST: Agreed PO unit cost must be strictly greater than zero.");
    }
    return pesewas;
  }

  function validateShipmentLinesPayload(items: ShipmentLineInput[]) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("SHIPMENT_ITEMS_REQUIRED: At least one shipment line is required.");
    }

    const seenLineNumbers = new Set<number>();
    return items.map((item) => {
      if (!Number.isInteger(item.lineNumber) || item.lineNumber <= 0) {
        throw new Error(`INVALID_LINE_NUMBER: lineNumber (${item.lineNumber}) must be a positive integer.`);
      }
      if (seenLineNumbers.has(item.lineNumber)) {
        throw new Error(`DUPLICATE_LINE_NUMBER: Duplicate lineNumber ${item.lineNumber} in shipment payload.`);
      }
      seenLineNumbers.add(item.lineNumber);

      if (!item.productId || item.productId.trim() === "") {
        throw new Error(`INVALID_PRODUCT_ID: productId is required for line ${item.lineNumber}.`);
      }
      if (!Number.isInteger(item.expectedUnits) || item.expectedUnits <= 0) {
        throw new Error(
          `INVALID_EXPECTED_UNITS: expectedUnits (${item.expectedUnits}) must be a positive integer on line ${item.lineNumber}.`
        );
      }

      const agreedPoUnitCostPesewas = parseOptionalPoUnitCostPesewas(item.agreedPoUnitCost);
      const valuationStatus: ShipmentItemValuationStatusValue =
        agreedPoUnitCostPesewas !== null ? "VALUED" : "MISSING_PO_PRICE";

      return {
        lineNumber: item.lineNumber,
        productId: item.productId.trim(),
        expectedUnits: item.expectedUnits,
        agreedPoUnitCostPesewas,
        valuationStatus,
      };
    });
  }

  async function verifyProductsBelongToBusiness(
    tx: any,
    businessId: string,
    productIds: string[]
  ): Promise<void> {
    const uniqueIds = sortDeterministicIds(productIds);
    const found = await tx.product.findMany({
      where: {
        id: { in: uniqueIds },
        businessId,
      },
      select: { id: true },
    });
    if (found.length !== uniqueIds.length) {
      throw new Error(
        "TENANT_PRODUCT_MISMATCH: One or more referenced products do not exist or belong to another business."
      );
    }
  }

  function buildReceiptFingerprint(
    shipmentId: string,
    lines: ReadonlyArray<{ shipmentItemId: string; acceptedUnits: number; rejectedUnits?: number }>
  ): string {
    const normalized = [...lines]
      .map((l) => ({
        shipmentItemId: l.shipmentItemId.trim(),
        acceptedUnits: l.acceptedUnits,
        rejectedUnits: l.rejectedUnits ?? 0,
      }))
      .sort((a, b) =>
        a.shipmentItemId < b.shipmentItemId ? -1 : a.shipmentItemId > b.shipmentItemId ? 1 : 0
      );
    return JSON.stringify({ shipmentId: shipmentId.trim(), lines: normalized });
  }

  async function createInboundShipment(input: CreateInboundShipmentInput, client?: any) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const shipmentNumber = input.shipmentNumber?.trim();
    if (!shipmentNumber) {
      throw new Error("SHIPMENT_NUMBER_REQUIRED: shipmentNumber is required.");
    }

    const initialStatus = input.status ?? "DRAFT";
    if (initialStatus !== "DRAFT" && initialStatus !== "IN_TRANSIT") {
      throw new Error(`INVALID_INITIAL_STATUS: Initial shipment status cannot be ${initialStatus}.`);
    }

    const normalizedLines = validateShipmentLinesPayload(input.items);
    const expectedTotalUnits = normalizedLines.reduce((sum, l) => sum + l.expectedUnits, 0);

    return await db.$transaction(async (tx: any) => {
      const existing = await tx.inboundShipment.findUnique({
        where: {
          businessId_shipmentNumber: {
            businessId: input.businessId,
            shipmentNumber,
          },
        },
      });
      if (existing) {
        throw new Error(
          `DUPLICATE_SHIPMENT_NUMBER: Shipment "${shipmentNumber}" already exists for this business.`
        );
      }

      if (input.supplierId && input.supplierId.trim()) {
        const supplier = await tx.supplier.findFirst({
          where: { id: input.supplierId.trim(), businessId: input.businessId },
          select: { id: true },
        });
        if (!supplier) {
          throw new Error("TENANT_SUPPLIER_MISMATCH: Supplier not found or belongs to another business.");
        }
      }

      await verifyProductsBelongToBusiness(
        tx,
        input.businessId,
        normalizedLines.map((l) => l.productId)
      );

      return await tx.inboundShipment.create({
        data: {
          businessId: input.businessId,
          shipmentNumber,
          supplierId: input.supplierId?.trim() || null,
          status: initialStatus,
          expectedTotalUnits,
          physicallyReceivedUnits: 0,
          inventoryPostedUnits: 0,
          isScopeFrozen: false,
          notes: input.notes?.trim() || null,
          createdById: input.createdById?.trim() || null,
          items: {
            create: normalizedLines.map((l) => ({
              lineNumber: l.lineNumber,
              productId: l.productId,
              expectedUnits: l.expectedUnits,
              physicallyReceivedUnits: 0,
              inventoryPostedUnits: 0,
              rejectedUnits: 0,
              agreedPoUnitCostPesewas: l.agreedPoUnitCostPesewas,
              valuationStatus: l.valuationStatus,
            })),
          },
        },
        include: {
          items: { orderBy: { lineNumber: "asc" } },
          supplier: true,
        },
      });
    });
  }

  async function addInboundShipmentLines(input: AddInboundShipmentLinesInput, client?: any) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const shipmentId = input.shipmentId.trim();
    const normalizedLines = validateShipmentLinesPayload(input.items);

    return await db.$transaction(async (tx: any) => {
      await acquireInboundShipmentLocks(tx, [shipmentId]);

      const shipment = await tx.inboundShipment.findFirst({
        where: { id: shipmentId, businessId: input.businessId },
        include: { items: { select: { lineNumber: true } } },
      });
      if (!shipment) {
        throw new Error("SHIPMENT_NOT_FOUND: Inbound shipment not found or belongs to another business.");
      }
      if (shipment.isScopeFrozen) {
        throw new Error("SHIPMENT_SCOPE_FROZEN: Cannot add lines to a frozen shipment scope.");
      }
      if (
        shipment.status === "CANCELLED" ||
        shipment.status === "PARTIALLY_RECEIVED" ||
        shipment.status === "FULLY_RECEIVED"
      ) {
        throw new Error(`INVALID_SHIPMENT_STATUS: Cannot add lines when shipment status is ${shipment.status}.`);
      }
      if (shipment.physicallyReceivedUnits > 0) {
        throw new Error(
          "SHIPMENT_SCOPE_FROZEN: Cannot add lines after physical receipt units have been recorded."
        );
      }
      const existingReceiptCount = await tx.batchShipmentReceipt.count({
        where: { shipmentId: shipment.id },
      });
      if (existingReceiptCount > 0) {
        throw new Error(
          "SHIPMENT_SCOPE_FROZEN: Cannot add lines after physical receipt activity has begun."
        );
      }

      const existingLineNumbers = new Set(shipment.items.map((i: any) => i.lineNumber));
      for (const line of normalizedLines) {
        if (existingLineNumbers.has(line.lineNumber)) {
          throw new Error(
            `DUPLICATE_LINE_NUMBER: lineNumber ${line.lineNumber} already exists on shipment ${shipment.shipmentNumber}.`
          );
        }
      }

      await verifyProductsBelongToBusiness(
        tx,
        input.businessId,
        normalizedLines.map((l) => l.productId)
      );

      await tx.inboundShipmentItem.createMany({
        data: normalizedLines.map((l) => ({
          shipmentId: shipment.id,
          lineNumber: l.lineNumber,
          productId: l.productId,
          expectedUnits: l.expectedUnits,
          physicallyReceivedUnits: 0,
          inventoryPostedUnits: 0,
          rejectedUnits: 0,
          agreedPoUnitCostPesewas: l.agreedPoUnitCostPesewas,
          valuationStatus: l.valuationStatus,
        })),
      });

      const addedUnits = normalizedLines.reduce((sum, l) => sum + l.expectedUnits, 0);
      return await tx.inboundShipment.update({
        where: { id: shipment.id },
        data: {
          expectedTotalUnits: { increment: addedUnits },
        },
        include: {
          items: { orderBy: { lineNumber: "asc" } },
        },
      });
    });
  }

  async function getInboundShipmentById(businessId: string, shipmentId: string, client?: any) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(businessId);
    }

    const shipment = await db.inboundShipment.findFirst({
      where: { id: shipmentId.trim(), businessId },
      include: {
        supplier: true,
        items: {
          orderBy: { lineNumber: "asc" },
          include: { product: true },
        },
        receipts: {
          orderBy: { receiptDate: "asc" },
          include: { items: true },
        },
      },
    });

    if (!shipment) {
      throw new Error("SHIPMENT_NOT_FOUND: Inbound shipment not found or belongs to another business.");
    }
    return shipment;
  }

  async function listInboundShipments(
    businessId: string,
    filter?: { status?: ShipmentStatusValue },
    client?: any
  ) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(businessId);
    }

    return await db.inboundShipment.findMany({
      where: {
        businessId,
        ...(filter?.status ? { status: filter.status } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: true,
        items: { orderBy: { lineNumber: "asc" } },
      },
    });
  }

  async function transitionInboundShipmentStatus(
    input: TransitionInboundShipmentStatusInput,
    client?: any
  ) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const shipmentId = input.shipmentId.trim();

    return await db.$transaction(async (tx: any) => {
      await acquireInboundShipmentLocks(tx, [shipmentId]);

      const shipment = await tx.inboundShipment.findFirst({
        where: { id: shipmentId, businessId: input.businessId },
      });
      if (!shipment) {
        throw new Error("SHIPMENT_NOT_FOUND: Inbound shipment not found or belongs to another business.");
      }
      if (shipment.isScopeFrozen) {
        throw new Error("SHIPMENT_SCOPE_FROZEN: Cannot transition status of a frozen shipment scope.");
      }

      if (input.targetStatus === "IN_TRANSIT") {
        if (shipment.status !== "DRAFT") {
          throw new Error(`INVALID_STATUS_TRANSITION: Cannot transition from ${shipment.status} to IN_TRANSIT.`);
        }
      } else if (input.targetStatus === "CANCELLED") {
        if (shipment.status !== "DRAFT" && shipment.status !== "IN_TRANSIT") {
          throw new Error(`INVALID_STATUS_TRANSITION: Cannot cancel shipment in status ${shipment.status}.`);
        }
        if (shipment.physicallyReceivedUnits > 0) {
          throw new Error(
            "CANCEL_BLOCKED_RECEIPTS_EXIST: Cannot cancel a shipment that has physically received units."
          );
        }
      }

      return await tx.inboundShipment.update({
        where: { id: shipment.id },
        data: { status: input.targetStatus },
      });
    });
  }

  async function recordPhysicalReceipt(input: RecordPhysicalReceiptInput, client?: any) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const receiptNumber = input.receiptNumber?.trim();
    if (!receiptNumber) {
      throw new Error("RECEIPT_NUMBER_REQUIRED: receiptNumber is required.");
    }
    const shipmentId = input.shipmentId.trim();
    if (!shipmentId) {
      throw new Error("SHIPMENT_ID_REQUIRED: shipmentId is required.");
    }
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new Error("RECEIPT_LINES_REQUIRED: At least one receipt line is required.");
    }

    const seenItemIds = new Set<string>();
    const normalizedLines = input.lines.map((line) => {
      const itemId = line.shipmentItemId?.trim();
      if (!itemId) {
        throw new Error("INVALID_SHIPMENT_ITEM_ID: shipmentItemId is required.");
      }
      if (seenItemIds.has(itemId)) {
        throw new Error(`DUPLICATE_RECEIPT_LINE: shipmentItemId "${itemId}" appears multiple times.`);
      }
      seenItemIds.add(itemId);

      if (!Number.isInteger(line.acceptedUnits) || line.acceptedUnits < 0) {
        throw new Error("INVALID_ACCEPTED_UNITS: acceptedUnits must be a non-negative integer.");
      }
      const rejectedUnits = line.rejectedUnits ?? 0;
      if (!Number.isInteger(rejectedUnits) || rejectedUnits < 0) {
        throw new Error("INVALID_REJECTED_UNITS: rejectedUnits must be a non-negative integer.");
      }
      if (line.acceptedUnits + rejectedUnits <= 0) {
        throw new Error(
          `EMPTY_RECEIPT_LINE: acceptedUnits + rejectedUnits must be > 0 for shipmentItemId "${itemId}".`
        );
      }

      return {
        shipmentItemId: itemId,
        acceptedUnits: line.acceptedUnits,
        rejectedUnits,
      };
    });

    const cleanIdemp = input.idempotencyKey?.trim() || null;
    const incomingFingerprint = buildReceiptFingerprint(shipmentId, normalizedLines);

    return await db.$transaction(async (tx: any) => {
      if (cleanIdemp) {
        await acquireFailClosedAdvisoryLock(tx, `rcpt_idemp:${input.businessId}:${cleanIdemp}`);

        const existingReceipt = await tx.batchShipmentReceipt.findFirst({
          where: { businessId: input.businessId, idempotencyKey: cleanIdemp },
          include: { items: true },
        });

        if (existingReceipt) {
          const existingFingerprint = buildReceiptFingerprint(
            existingReceipt.shipmentId,
            existingReceipt.items.map((ri: any) => ({
              shipmentItemId: ri.shipmentItemId,
              acceptedUnits: ri.acceptedUnits,
              rejectedUnits: ri.rejectedUnits,
            }))
          );

          if (existingFingerprint !== incomingFingerprint) {
            throw new Error(
              `IDEMPOTENCY_CONFLICT: idempotencyKey "${cleanIdemp}" was already used with a different receipt payload.`
            );
          }

          return { receipt: existingReceipt, idempotentReplay: true };
        }
      }

      await acquireInboundShipmentLocks(tx, [shipmentId]);

      const shipment = await tx.inboundShipment.findFirst({
        where: { id: shipmentId, businessId: input.businessId },
      });
      if (!shipment) {
        throw new Error("SHIPMENT_NOT_FOUND: Inbound shipment not found or belongs to another business.");
      }
      if (shipment.status === "CANCELLED" || shipment.status === "DRAFT") {
        throw new Error(
          `INVALID_SHIPMENT_STATUS: Cannot record physical receipt when shipment status is ${shipment.status}.`
        );
      }

      const sortedItemIds = sortDeterministicIds(normalizedLines.map((l) => l.shipmentItemId));
      await acquireInboundShipmentItemLocks(tx, sortedItemIds);

      const shipmentItems = await tx.inboundShipmentItem.findMany({
        where: {
          id: { in: sortedItemIds },
          shipmentId: shipment.id,
        },
      });
      if (shipmentItems.length !== sortedItemIds.length) {
        throw new Error(
          "SHIPMENT_LINE_MISMATCH: One or more shipmentItemIds do not belong to the specified shipment."
        );
      }

      const itemById = new Map<string, any>();
      for (const si of shipmentItems) {
        itemById.set(si.id, si);
      }

      let totalAcceptedDelta = 0;
      let hasBlockedMissingPoPrice = false;
      const receiptItemPayloads: Array<{
        shipmentItemId: string;
        acceptedUnits: number;
        rejectedUnits: number;
        valuationStatus: ReceiptLineValuationStatusValue;
        agreedPoUnitCostPesewas: bigint | null;
        totalCostPesewas: bigint | null;
        reviewReason: string | null;
      }> = [];

      for (const line of normalizedLines) {
        const si = itemById.get(line.shipmentItemId);
        const nextAccepted = si.physicallyReceivedUnits + line.acceptedUnits;
        if (nextAccepted > si.expectedUnits) {
          throw new Error(
            `ERR_OVER_RECEIPT: Line #${si.lineNumber} accepted (${nextAccepted}) exceeds expectedUnits (${si.expectedUnits}).`
          );
        }

        totalAcceptedDelta += line.acceptedUnits;

        let valuationStatus: ReceiptLineValuationStatusValue;
        let agreedPoUnitCostPesewas: bigint | null = null;
        let totalCostPesewas: bigint | null = null;
        let reviewReason: string | null = null;

        if (line.acceptedUnits === 0 && line.rejectedUnits > 0) {
          valuationStatus = "REJECTED_AT_DELIVERY";
        } else if (si.agreedPoUnitCostPesewas === null || BigInt(si.agreedPoUnitCostPesewas) <= 0n) {
          valuationStatus = "BLOCKED_MISSING_PO_PRICE";
          reviewReason = "Missing agreed PO unit price; blocked pending manual review.";
          hasBlockedMissingPoPrice = true;
        } else {
          valuationStatus = "VALUED_READY_FOR_POSTING";
          agreedPoUnitCostPesewas = BigInt(si.agreedPoUnitCostPesewas);
          totalCostPesewas = BigInt(line.acceptedUnits) * agreedPoUnitCostPesewas;
        }

        receiptItemPayloads.push({
          shipmentItemId: line.shipmentItemId,
          acceptedUnits: line.acceptedUnits,
          rejectedUnits: line.rejectedUnits,
          valuationStatus,
          agreedPoUnitCostPesewas,
          totalCostPesewas,
          reviewReason,
        });
      }

      const receiptStatus: ReceiptStatusValue = hasBlockedMissingPoPrice
        ? "MANUAL_REVIEW_REQUIRED"
        : "PENDING_VERIFICATION";

      const createdReceipt = await tx.batchShipmentReceipt.create({
        data: {
          businessId: input.businessId,
          shipmentId: shipment.id,
          receiptNumber,
          receiptDate: input.receiptDate ? new Date(input.receiptDate) : new Date(),
          status: receiptStatus,
          idempotencyKey: cleanIdemp,
          notes: input.notes?.trim() || null,
          receivedById: input.receivedById?.trim() || null,
          items: {
            create: receiptItemPayloads.map((p) => ({
              shipmentItemId: p.shipmentItemId,
              acceptedUnits: p.acceptedUnits,
              rejectedUnits: p.rejectedUnits,
              valuationStatus: p.valuationStatus,
              agreedPoUnitCostPesewas: p.agreedPoUnitCostPesewas,
              totalCostPesewas: p.totalCostPesewas,
              batchId: null,
              batchItemId: null,
              reviewReason: p.reviewReason,
            })),
          },
        },
        include: { items: true },
      });

      const lineByItemId = new Map<string, { acceptedUnits: number; rejectedUnits: number }>();
      for (const l of normalizedLines) {
        lineByItemId.set(l.shipmentItemId, {
          acceptedUnits: l.acceptedUnits,
          rejectedUnits: l.rejectedUnits,
        });
      }

      for (const itemId of sortedItemIds) {
        const delta = lineByItemId.get(itemId)!;
        await tx.inboundShipmentItem.update({
          where: { id: itemId },
          data: {
            physicallyReceivedUnits: { increment: delta.acceptedUnits },
            rejectedUnits: { increment: delta.rejectedUnits },
          },
        });
      }

      const nextShipmentPhysical = shipment.physicallyReceivedUnits + totalAcceptedDelta;
      let nextShipmentStatus: ShipmentStatusValue = shipment.status;
      if (nextShipmentPhysical >= shipment.expectedTotalUnits) {
        nextShipmentStatus = "FULLY_RECEIVED";
      } else if (nextShipmentPhysical > 0) {
        nextShipmentStatus = "PARTIALLY_RECEIVED";
      }

      await tx.inboundShipment.update({
        where: { id: shipment.id },
        data: {
          physicallyReceivedUnits: { increment: totalAcceptedDelta },
          status: nextShipmentStatus,
          isScopeFrozen: true,
        },
      });

      return { receipt: createdReceipt, idempotentReplay: false };
    });
  }

  async function approveShipmentItemPoPrice(
    input: ApproveShipmentItemPoPriceInput,
    client?: any
  ) {
    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const shipmentItemId = input.shipmentItemId.trim();
    const reviewerId = input.reviewerId?.trim();
    const reviewReason = input.reviewReason?.trim();

    if (!reviewerId) {
      throw new Error("REVIEWER_REQUIRED: reviewerId is required for PO price approval.");
    }
    if (!reviewReason) {
      throw new Error("REVIEW_REASON_REQUIRED: reviewReason is required for PO price approval.");
    }

    const approvedPesewas = parseDecimalToPesewasStrict(input.agreedPoUnitCost, {
      allowNegative: false,
    });
    if (approvedPesewas <= 0n) {
      throw new Error("INVALID_PO_UNIT_COST: Approved PO unit cost must be strictly greater than zero.");
    }

    return await db.$transaction(async (tx: any) => {
      const itemRef = await tx.inboundShipmentItem.findFirst({
        where: { id: shipmentItemId, shipment: { businessId: input.businessId } },
        select: { id: true, shipmentId: true },
      });
      if (!itemRef) {
        throw new Error(
          "SHIPMENT_ITEM_NOT_FOUND: Inbound shipment item not found or belongs to another business."
        );
      }

      await acquireInboundShipmentLocks(tx, [itemRef.shipmentId]);
      await acquireInboundShipmentItemLocks(tx, [itemRef.id]);

      const item = await tx.inboundShipmentItem.findUniqueOrThrow({
        where: { id: itemRef.id },
      });

      if (item.valuationStatus !== "MISSING_PO_PRICE" && item.valuationStatus !== "MANUAL_REVIEW_REQUIRED") {
        throw new Error(
          `INVALID_VALUATION_STATE: Shipment line #${item.lineNumber} has status ${item.valuationStatus} and does not require missing-price approval.`
        );
      }

      const now = new Date();
      const updatedItem = await tx.inboundShipmentItem.update({
        where: { id: item.id },
        data: {
          agreedPoUnitCostPesewas: approvedPesewas,
          valuationStatus: "APPROVED_FOR_POSTING",
          reviewReason,
          reviewedById: reviewerId,
          reviewedAt: now,
        },
      });

      const blockedLines = await tx.batchShipmentReceiptItem.findMany({
        where: {
          shipmentItemId: item.id,
          valuationStatus: "BLOCKED_MISSING_PO_PRICE",
          receipt: { status: { not: "REVERSED" } },
        },
      });

      const affectedReceiptIds = new Set<string>();
      for (const line of blockedLines) {
        affectedReceiptIds.add(line.receiptId);
        await tx.batchShipmentReceiptItem.update({
          where: { id: line.id },
          data: {
            valuationStatus: "VALUED_READY_FOR_POSTING",
            agreedPoUnitCostPesewas: approvedPesewas,
            totalCostPesewas: BigInt(line.acceptedUnits) * approvedPesewas,
            reviewReason,
            reviewedById: reviewerId,
            reviewedAt: now,
          },
        });
      }

      for (const receiptId of sortDeterministicIds(Array.from(affectedReceiptIds))) {
        const remainingBlocked = await tx.batchShipmentReceiptItem.count({
          where: {
            receiptId,
            valuationStatus: "BLOCKED_MISSING_PO_PRICE",
          },
        });
        if (remainingBlocked === 0) {
          await tx.batchShipmentReceipt.update({
            where: { id: receiptId },
            data: { status: "PENDING_VERIFICATION" },
          });
        }
      }

      return updatedItem;
    });
  }

  // =========================================================================
  // D. STAGE 4B.3: INVENTORY & GRNI POSTING (DR 1310 / CR 2120)
  // =========================================================================

  async function postPhysicalReceiptInventoryAndGrni(
    input: PostPhysicalReceiptInventoryInput,
    client?: any
  ) {
    if (
      !deps.formatPesewasToDecimalString ||
      !deps.acquireInventoryLocks ||
      !deps.checkPostingCutoverEligibility ||
      !deps.createFinancialEvent ||
      !deps.createJournalTransaction
    ) {
      throw new Error("STAGE_4B_3_DEPS_MISSING: Required inventory/financial dependencies were not provided.");
    }

    const formatPesewas = deps.formatPesewasToDecimalString;
    const acquireInvLocks = deps.acquireInventoryLocks;
    const checkCutover = deps.checkPostingCutoverEligibility;
    const createFinEvent = deps.createFinancialEvent;
    const createJournal = deps.createJournalTransaction;

    const db: any = client || prisma;
    if (!client) {
      await ensureDefaultBusiness(input.businessId);
    }

    const receiptId = input.receiptId?.trim();
    const postedById = input.postedById?.trim();
    if (!receiptId) {
      throw new Error("RECEIPT_ID_REQUIRED: receiptId is required.");
    }
    if (!postedById) {
      throw new Error("POSTED_BY_REQUIRED: postedById is required.");
    }

    return await db.$transaction(async (tx: any) => {
      // 1. Advisory lock on receipt posting (Tier 0)
      const postLockKey = `rcpt_post:${input.businessId}:${receiptId}`;
      await acquireFailClosedAdvisoryLock(tx, postLockKey);

      const receipt = await tx.batchShipmentReceipt.findFirst({
        where: { id: receiptId, businessId: input.businessId },
        include: {
          shipment: true,
          items: {
            include: { shipmentItem: true },
          },
        },
      });

      if (!receipt) {
        throw new Error("RECEIPT_NOT_FOUND: Physical receipt not found or belongs to another business.");
      }
      if (receipt.status === "POSTED") {
        return { receipt, idempotentReplay: true };
      }
      if (receipt.status === "REVERSED") {
        throw new Error("RECEIPT_ALREADY_REVERSED: Cannot post a reversed physical receipt.");
      }

      // Check for any unvalued accepted lines before posting
      const blockedLines = receipt.items.filter(
        (ri: any) => ri.acceptedUnits > 0 && ri.valuationStatus === "BLOCKED_MISSING_PO_PRICE"
      );
      if (receipt.status === "MANUAL_REVIEW_REQUIRED" || blockedLines.length > 0) {
        throw new Error(
          "RECEIPT_BLOCKED_MISSING_PO_PRICE: Cannot post receipt containing unvalued lines; approve PO prices first."
        );
      }

      // 2. Cutover gate (fail closed before creating any Batch, BatchItem, or Journal)
      const gate = await checkCutover(input.businessId, tx);
      if (!gate.eligible) {
        throw new Error(
          gate.reason ||
            "ERR_CUTOVER_NOT_APPROVED: General Ledger cutover date has not been formally approved."
        );
      }

      // 3. Canonical lock order: InboundShipment -> InboundShipmentItem ASC -> Product ASC -> Batch ASC -> BatchItem ASC
      await acquireInboundShipmentLocks(tx, [receipt.shipmentId]);
      const sortedShipmentItemIds = sortDeterministicIds(
        receipt.items.map((ri: any) => ri.shipmentItemId)
      );
      await acquireInboundShipmentItemLocks(tx, sortedShipmentItemIds);

      const sortedProductIds = sortDeterministicIds(
        receipt.items.map((ri: any) => ri.shipmentItem?.productId)
      );
      await acquireInvLocks(tx, { productIds: sortedProductIds });

      const existingBatches = await tx.batch.findMany({
        where: { shipmentItemId: { in: sortedShipmentItemIds } },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const existingBatchIds = sortDeterministicIds(existingBatches.map((b: any) => b.id));
      if (existingBatchIds.length > 0) {
        await acquireInvLocks(tx, { batchIds: existingBatchIds });
        const existingBatchItems = await tx.batchItem.findMany({
          where: {
            batchId: { in: existingBatchIds },
            productId: { in: sortedProductIds },
          },
          select: { id: true },
          orderBy: { id: "asc" },
        });
        const existingBatchItemIds = sortDeterministicIds(existingBatchItems.map((bi: any) => bi.id));
        if (existingBatchItemIds.length > 0) {
          await acquireInvLocks(tx, { batchItemIds: existingBatchItemIds });
        }
      }

      // 4. Filter eligible accepted & valued lines (REJECTED_AT_DELIVERY lines are never posted)
      const eligibleLines = [...receipt.items]
        .filter(
          (ri: any) =>
            ri.valuationStatus === "VALUED_READY_FOR_POSTING" && ri.acceptedUnits > 0
        )
        .sort((a: any, b: any) =>
          a.shipmentItemId < b.shipmentItemId ? -1 : a.shipmentItemId > b.shipmentItemId ? 1 : 0
        );

      if (eligibleLines.length === 0) {
        throw new Error(
          "NO_POSTABLE_RECEIPT_LINES: Receipt contains no accepted, valued units eligible for inventory posting."
        );
      }

      // 5. Verify COA accounts 1310 (Inventory) & 2120 (GRNI)
      const invAccount = await tx.account.findFirst({
        where: { businessId: input.businessId, code: "1310", isActive: true },
      });
      if (!invAccount) {
        throw new Error("Posting Accounts Error: Inventory account (1310) not found or inactive.");
      }
      const grniAccount = await tx.account.findFirst({
        where: { businessId: input.businessId, code: "2120", isActive: true },
      });
      if (!grniAccount) {
        throw new Error("Posting Accounts Error: GRNI account (2120) not found or inactive.");
      }

      // 6. Create/Reuse 1 Batch per shipmentItemId + BatchItem + InventoryTransaction(PURCHASE)
      let totalGrniPesewas = 0n;
      let totalPostedUnits = 0;

      for (const line of eligibleLines) {
        const si = line.shipmentItem;
        if (!si) {
          throw new Error(`SHIPMENT_ITEM_MISSING: Missing shipmentItem for receipt line ${line.id}.`);
        }

        if (
          line.agreedPoUnitCostPesewas === null ||
          BigInt(line.agreedPoUnitCostPesewas) <= 0n
        ) {
          throw new Error(
            `INVALID_PO_UNIT_COST: Receipt line ${line.id} lacks a positive agreed PO unit cost.`
          );
        }

        const unitCostPesewas = BigInt(line.agreedPoUnitCostPesewas);
        const lineCostPesewas = BigInt(line.acceptedUnits) * unitCostPesewas;
        if (line.totalCostPesewas !== null && BigInt(line.totalCostPesewas) !== lineCostPesewas) {
          throw new Error(
            `VALUATION_MISMATCH: Receipt line ${line.id} totalCostPesewas (${line.totalCostPesewas}) != ${line.acceptedUnits} * ${unitCostPesewas}.`
          );
        }

        const nextPostedForLine = si.inventoryPostedUnits + line.acceptedUnits;
        if (nextPostedForLine > si.physicallyReceivedUnits) {
          throw new Error(
            `INVENTORY_POST_EXCEEDS_PHYSICAL: Line #${si.lineNumber} posted (${nextPostedForLine}) > physicallyReceivedUnits (${si.physicallyReceivedUnits}).`
          );
        }

        totalGrniPesewas += lineCostPesewas;
        totalPostedUnits += line.acceptedUnits;

        let targetBatch = await tx.batch.findUnique({
          where: { shipmentItemId: si.id },
        });
        let targetBatchItem: any;

        if (!targetBatch) {
          const lineCostStr = formatPesewas(lineCostPesewas);
          const unitCostStr = formatPesewas(unitCostPesewas);
          targetBatch = await tx.batch.create({
            data: {
              businessId: input.businessId,
              supplierId: receipt.shipment.supplierId || null,
              shipmentItemId: si.id,
              reference: `SHP-${receipt.shipment.shipmentNumber}-L${si.lineNumber}`,
              purchaseDate: receipt.receiptDate,
              status: "ACTIVE",
              purchaseCost: lineCostStr,
              additionalCosts: "0.00",
              totalInvestment: lineCostStr,
              hasCommencedSales: false,
              salesHistoryStatus: "VERIFIED_UNSOLD",
              notes: `Shipment ${receipt.shipment.shipmentNumber} Line #${si.lineNumber} (${receipt.receiptNumber})`,
              batchItems: {
                create: [
                  {
                    productId: si.productId,
                    quantityPurchased: line.acceptedUnits,
                    quantityRemaining: line.acceptedUnits,
                    unitCost: unitCostStr,
                    totalCost: lineCostStr,
                    totalCostPesewas: lineCostPesewas,
                    remainingCostPesewas: lineCostPesewas,
                  },
                ],
              },
            },
            include: { batchItems: true },
          });
          targetBatchItem = targetBatch.batchItems[0];
        } else {
          targetBatchItem = await tx.batchItem.findFirst({
            where: { batchId: targetBatch.id, productId: si.productId },
          });
          if (!targetBatchItem) {
            throw new Error(
              `BATCH_ITEM_MISSING: Batch ${targetBatch.id} for shipment line ${si.id} has no BatchItem for product ${si.productId}.`
            );
          }

          const prevTotalPesewas =
            targetBatchItem.totalCostPesewas !== null && targetBatchItem.totalCostPesewas !== undefined
              ? BigInt(targetBatchItem.totalCostPesewas)
              : parseDecimalToPesewasStrict(targetBatchItem.totalCost);
          const nextTotalPesewas = prevTotalPesewas + lineCostPesewas;
          const nextQtyPurchased = targetBatchItem.quantityPurchased + line.acceptedUnits;
          const nextQtyRemaining = targetBatchItem.quantityRemaining + line.acceptedUnits;
          const derivedUnitPesewas = nextTotalPesewas / BigInt(nextQtyPurchased);

          const batchItemUpdateData: any = {
            quantityPurchased: nextQtyPurchased,
            quantityRemaining: nextQtyRemaining,
            unitCost: formatPesewas(derivedUnitPesewas),
            totalCost: formatPesewas(nextTotalPesewas),
          };
          if (
            targetBatchItem.totalCostPesewas !== null &&
            targetBatchItem.totalCostPesewas !== undefined &&
            targetBatchItem.remainingCostPesewas !== null &&
            targetBatchItem.remainingCostPesewas !== undefined
          ) {
            batchItemUpdateData.totalCostPesewas = nextTotalPesewas;
            batchItemUpdateData.remainingCostPesewas =
              BigInt(targetBatchItem.remainingCostPesewas) + lineCostPesewas;
          }

          targetBatchItem = await tx.batchItem.update({
            where: { id: targetBatchItem.id },
            data: batchItemUpdateData,
          });

          const prevPurchasePesewas = parseDecimalToPesewasStrict(targetBatch.purchaseCost);
          const prevAddlPesewas = parseDecimalToPesewasStrict(targetBatch.additionalCosts);
          const nextPurchasePesewas = prevPurchasePesewas + lineCostPesewas;
          const nextInvestmentPesewas = nextPurchasePesewas + prevAddlPesewas;

          await tx.batch.update({
            where: { id: targetBatch.id },
            data: {
              purchaseCost: formatPesewas(nextPurchasePesewas),
              totalInvestment: formatPesewas(nextInvestmentPesewas),
              status: targetBatch.status === "COMPLETED" ? "ACTIVE" : targetBatch.status,
            },
          });
        }

        await tx.inventoryTransaction.create({
          data: {
            businessId: input.businessId,
            productId: si.productId,
            batchId: targetBatch.id,
            type: "PURCHASE",
            quantity: line.acceptedUnits,
            referenceId: receipt.id,
            note: `Goods receipt #${receipt.receiptNumber} (Shipment ${receipt.shipment.shipmentNumber} Line #${si.lineNumber})`,
          },
        });

        await tx.batchShipmentReceiptItem.update({
          where: { id: line.id },
          data: {
            valuationStatus: "POSTED",
            batchId: targetBatch.id,
            batchItemId: targetBatchItem.id,
          },
        });

        await tx.inboundShipmentItem.update({
          where: { id: si.id },
          data: {
            inventoryPostedUnits: { increment: line.acceptedUnits },
          },
        });
      }

      await tx.inboundShipment.update({
        where: { id: receipt.shipmentId },
        data: {
          inventoryPostedUnits: { increment: totalPostedUnits },
        },
      });

      // 7. Post balanced GRNI journal: DR 1310 Inventory / CR 2120 GRNI
      const eventIdempKey = input.idempotencyKey?.trim()
        ? `rcpt_grni_${input.businessId}_${input.idempotencyKey.trim()}`
        : `rcpt_grni_${receipt.id}`;

      const event = await createFinEvent(
        {
          businessId: input.businessId,
          eventType: "INVENTORY_PURCHASE",
          sourceType: "BATCH_SHIPMENT_RECEIPT",
          sourceId: receipt.id,
          idempotencyKey: eventIdempKey,
          metadata: {
            receiptId: receipt.id,
            receiptNumber: receipt.receiptNumber,
            shipmentId: receipt.shipmentId,
            shipmentNumber: receipt.shipment.shipmentNumber,
            totalGrniPesewas: totalGrniPesewas.toString(),
            totalPostedUnits,
          },
        },
        tx
      );

      if (event?.isIdempotentReplay) {
        throw new Error(
          `DUPLICATE_GRNI_JOURNAL: FinancialEvent ${event.id} (${eventIdempKey}) already exists and cannot be reused.`
        );
      }

      const grniAmountNum = Number(formatPesewas(totalGrniPesewas));
      const journal = await createJournal(
        {
          businessId: input.businessId,
          description: `Goods Receipt #${receipt.receiptNumber} (Shipment ${receipt.shipment.shipmentNumber})`,
          transactionDate: receipt.receiptDate,
          eventId: event.id,
          postedById,
          autoPost: true,
          lines: [
            {
              accountId: invAccount.id,
              debit: grniAmountNum,
              credit: 0,
              description: `Merchandise Inventory Receipt #${receipt.receiptNumber}`,
            },
            {
              accountId: grniAccount.id,
              debit: 0,
              credit: grniAmountNum,
              description: `GRNI Accrual #${receipt.receiptNumber}`,
            },
          ],
        },
        tx
      );

      const postedReceipt = await tx.batchShipmentReceipt.update({
        where: { id: receipt.id },
        data: {
          status: "POSTED",
          journalTransactionId: journal.id,
        },
        include: { items: true },
      });

      return {
        receipt: postedReceipt,
        journalTransactionId: journal.id,
        financialEventId: event.id,
        totalGrniPesewas,
        totalPostedUnits,
        idempotentReplay: false,
      };
    });
  }

  return {
    createInboundShipment,
    addInboundShipmentLines,
    getInboundShipmentById,
    listInboundShipments,
    transitionInboundShipmentStatus,
    recordPhysicalReceipt,
    approveShipmentItemPoPrice,
    postPhysicalReceiptInventoryAndGrni,
  };
}
