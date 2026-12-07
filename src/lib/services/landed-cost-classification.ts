import { prisma, ensureDefaultBusiness } from "@/lib/db/prisma";
import {
  acquireFailClosedAdvisoryLock,
  acquireInboundShipmentLocks,
  acquireSupplierInvoiceLineLocks,
  acquireSupplierInvoiceLocks,
} from "@/lib/inventory/locking";
export type LandedCostCategory =
  | "FREIGHT_INTL"
  | "INBOUND_WAREHOUSE_TRANSPORT"
  | "IMPORT_CUSTOMS_DUTY"
  | "CUSTOMS_BROKERAGE_CLEARANCE"
  | "PORT_TERMINAL_HANDLING"
  | "CARGO_INSURANCE"
  | "MANDATORY_IMPORT_INSPECTION"
  | "IMPORT_VAT"
  | "DEMURRAGE_PENALTY_STORAGE"
  | "WAREHOUSE_RENT_UTILITIES"
  | "CUSTOMER_DELIVERY"
  | "MARKETING_PROMO"
  | "RETAIL_PACKAGING"
  | "GENERAL_OPEX"
  | "UNCLASSIFIED";

export type LandedCostClassificationStatus =
  | "PENDING_CLASSIFICATION"
  | "ELIGIBLE_FOR_CAPITALIZATION"
  | "BLOCKED_NON_CAPITALIZABLE"
  | "BLOCKED_IMPORT_VAT"
  | "MANUAL_REVIEW_REQUIRED";

/**
 * Stage 4D.3: Landed-Cost Classification & Eligibility Enforcement
 *
 * Implements POL-4.1, POL-4.2, POL-4.5, POL-4.7, and D-4D-04 (1:1 target shipment scope).
 * Classification never creates accounting journals or 1390 allocations.
 */

export const ELIGIBLE_LANDED_COST_CATEGORIES: ReadonlySet<LandedCostCategory> = new Set([
  "FREIGHT_INTL",
  "INBOUND_WAREHOUSE_TRANSPORT",
  "IMPORT_CUSTOMS_DUTY",
  "CUSTOMS_BROKERAGE_CLEARANCE",
  "PORT_TERMINAL_HANDLING",
  "CARGO_INSURANCE",
  "MANDATORY_IMPORT_INSPECTION",
]);

export const BLOCKED_NON_CAPITALIZABLE_CATEGORIES: ReadonlySet<LandedCostCategory> = new Set([
  "DEMURRAGE_PENALTY_STORAGE",
  "WAREHOUSE_RENT_UTILITIES",
  "CUSTOMER_DELIVERY",
  "MARKETING_PROMO",
  "RETAIL_PACKAGING",
  "GENERAL_OPEX",
]);

export const ALL_LANDED_COST_CATEGORIES: ReadonlySet<string> = new Set([
  ...ELIGIBLE_LANDED_COST_CATEGORIES,
  ...BLOCKED_NON_CAPITALIZABLE_CATEGORIES,
  "IMPORT_VAT",
  "UNCLASSIFIED",
]);

export interface ClassifyLandedCostInput {
  businessId: string;
  invoiceLineId: string;
  targetShipmentId: string;
  category: LandedCostCategory | string;
  rationale?: string | null;
  actorId: string;
  isSupplierCreditAdjustment?: boolean;
}

export interface ClassificationOutcome {
  category: LandedCostCategory;
  status: LandedCostClassificationStatus;
  reason: string;
  isEligibleForCapitalization: boolean;
}

export interface EligibilityEvaluationResult {
  eligible: boolean;
  invoiceLineId: string;
  targetShipmentId: string | null;
  category: LandedCostCategory | null;
  status: LandedCostClassificationStatus | null;
  blockingReasons: string[];
}

export interface LandedCostClassificationDeps {
  ensureDefaultBusiness: (businessId: string) => Promise<any>;
  acquireFailClosedAdvisoryLock: (tx: any, lockKey: string) => Promise<void>;
  acquireSupplierInvoiceLocks: (tx: any, invoiceIds: string[]) => Promise<string[]>;
  acquireSupplierInvoiceLineLocks: (tx: any, invoiceLineIds: string[]) => Promise<string[]>;
  acquireInboundShipmentLocks: (tx: any, shipmentIds: string[]) => Promise<string[]>;
}

const DEFAULT_DEPS: LandedCostClassificationDeps = {
  ensureDefaultBusiness,
  acquireFailClosedAdvisoryLock,
  acquireSupplierInvoiceLocks,
  acquireSupplierInvoiceLineLocks,
  acquireInboundShipmentLocks,
};

/**
 * Validates that category is an explicit member of LandedCostCategory.
 * Never infers category from invoice line descriptions.
 */
export function validateExplicitLandedCostCategory(
  category: string | null | undefined
): LandedCostCategory {
  if (typeof category !== "string" || category.trim() === "") {
    throw new Error(
      "ERR_CATEGORY_REQUIRED: Explicit LandedCostCategory is required; cannot infer from description."
    );
  }
  const normalized = category.trim();
  if (!ALL_LANDED_COST_CATEGORIES.has(normalized)) {
    throw new Error(
      `ERR_INVALID_LANDED_COST_CATEGORY: Category "${normalized}" is not a permitted LandedCostCategory.`
    );
  }
  return normalized as LandedCostCategory;
}

/**
 * Deterministically resolves classification status from category and operational constraints.
 * Callers cannot forge ELIGIBLE_FOR_CAPITALIZATION directly.
 */
export function resolveClassificationOutcome(params: {
  category: LandedCostCategory;
  lineType: string;
  hasCommencedSalesOnShipment: boolean;
  isSupplierCreditAdjustment?: boolean;
  rationale?: string | null;
}): ClassificationOutcome {
  const {
    category,
    lineType,
    hasCommencedSalesOnShipment,
    isSupplierCreditAdjustment = false,
    rationale,
  } = params;

  // POL-4.2: Import VAT always blocked
  if (lineType === "IMPORT_VAT_BLOCKED" || category === "IMPORT_VAT") {
    return {
      category: category === "IMPORT_VAT" ? "IMPORT_VAT" : category,
      status: "BLOCKED_IMPORT_VAT",
      reason:
        rationale?.trim() ||
        "POL-4.2: Import VAT remains blocked pending independent tax classification.",
      isEligibleForCapitalization: false,
    };
  }

  // POL-4.7: Supplier credit landed-cost adjustment requires manual review
  if (isSupplierCreditAdjustment) {
    return {
      category,
      status: "MANUAL_REVIEW_REQUIRED",
      reason:
        rationale?.trim() ||
        "POL-4.7: Supplier landed-cost credit adjustment requires manual review.",
      isEligibleForCapitalization: false,
    };
  }

  // POL-4.5: Non-capitalizable operating/penalty categories blocked
  if (BLOCKED_NON_CAPITALIZABLE_CATEGORIES.has(category)) {
    return {
      category,
      status: "BLOCKED_NON_CAPITALIZABLE",
      reason:
        rationale?.trim() ||
        `POL-4.5: Category ${category} is not eligible for landed-cost capitalization.`,
      isEligibleForCapitalization: false,
    };
  }

  // Unclassified costs route to manual review
  if (category === "UNCLASSIFIED") {
    return {
      category,
      status: "MANUAL_REVIEW_REQUIRED",
      reason:
        rationale?.trim() ||
        "UNCLASSIFIED_COST: Cost category is unclassified and requires manual review.",
      isEligibleForCapitalization: false,
    };
  }

  // POL-4.1: Late landed cost on shipment with commenced sales routes to manual review
  if (hasCommencedSalesOnShipment) {
    return {
      category,
      status: "MANUAL_REVIEW_REQUIRED",
      reason:
        rationale?.trim() ||
        "POL-4.1: Target shipment has batches with commenced sales; automatic capitalization is blocked pending manual review.",
      isEligibleForCapitalization: false,
    };
  }

  if (ELIGIBLE_LANDED_COST_CATEGORIES.has(category)) {
    return {
      category,
      status: "ELIGIBLE_FOR_CAPITALIZATION",
      reason:
        rationale?.trim() ||
        `POL-4.5: Classified as eligible landed-cost category ${category}.`,
      isEligibleForCapitalization: true,
    };
  }

  throw new Error(`ERR_UNHANDLED_CATEGORY: Unexpected category "${category}".`);
}

/**
 * Guards status transitions so blocked or manual-review states cannot be forged to eligible
 * without resolving the underlying category/sales/credit conditions.
 */
export function assertValidClassificationTransition(params: {
  previousStatus: LandedCostClassificationStatus | null;
  nextStatus: LandedCostClassificationStatus;
  nextCategory: LandedCostCategory;
  hasAllocatedHistory: boolean;
}): void {
  const { previousStatus, nextStatus, nextCategory, hasAllocatedHistory } = params;

  if (hasAllocatedHistory && nextStatus !== "ELIGIBLE_FOR_CAPITALIZATION") {
    throw new Error(
      "ERR_ALLOCATION_HISTORY_EXISTS: Cannot reclassify invoice line with active landed-cost allocations; reverse allocations first."
    );
  }

  if (nextStatus === "ELIGIBLE_FOR_CAPITALIZATION" && !ELIGIBLE_LANDED_COST_CATEGORIES.has(nextCategory)) {
    throw new Error(
      `ERR_INVALID_STATUS_TRANSITION: Cannot transition to ELIGIBLE_FOR_CAPITALIZATION with non-eligible category ${nextCategory}.`
    );
  }

  if (previousStatus === "BLOCKED_IMPORT_VAT" && nextStatus === "ELIGIBLE_FOR_CAPITALIZATION" && nextCategory === "IMPORT_VAT") {
    throw new Error(
      "ERR_IMPORT_VAT_BLOCKED: Import VAT cannot transition to ELIGIBLE_FOR_CAPITALIZATION."
    );
  }
}

export async function classifyLandedCostInvoiceLineCore(
  deps: LandedCostClassificationDeps,
  db: any,
  input: ClassifyLandedCostInput
) {
  await deps.ensureDefaultBusiness(input.businessId);

  const invoiceLineId = input.invoiceLineId?.trim();
  const targetShipmentId = input.targetShipmentId?.trim();
  const actorId = input.actorId?.trim();

  if (!invoiceLineId) {
    throw new Error("ERR_INVOICE_LINE_REQUIRED: invoiceLineId is required.");
  }
  if (!targetShipmentId) {
    throw new Error("ERR_TARGET_SHIPMENT_REQUIRED: targetShipmentId is required (D-4D-04 1:1 scope).");
  }
  if (!actorId) {
    throw new Error("ERR_ACTOR_REQUIRED: actorId is required for classification auditability.");
  }

  const category = validateExplicitLandedCostCategory(input.category);

  return await db.$transaction(async (tx: any) => {
    // Tier 1: Entity advisory lock
    await deps.acquireFailClosedAdvisoryLock(
      tx,
      `lc_cls:${input.businessId}:${invoiceLineId}`
    );

    // Pre-fetch line to get invoiceId for canonical Tier 2 -> Tier 3 lock order
    const preLine = await tx.supplierInvoiceLine.findUnique({
      where: { id: invoiceLineId },
      include: {
        invoice: true,
        landedCostClassification: true,
        landedCostAllocations: {
          where: { status: "ALLOCATED" },
          select: { id: true },
        },
      },
    });

    if (!preLine || preLine.invoice?.businessId !== input.businessId) {
      throw new Error("ERR_INVOICE_LINE_NOT_FOUND: Supplier invoice line not found in this business.");
    }

    // Tier 2: SupplierInvoice ASC -> SupplierInvoiceLine ASC
    await deps.acquireSupplierInvoiceLocks(tx, [preLine.invoiceId]);
    await deps.acquireSupplierInvoiceLineLocks(tx, [invoiceLineId]);
    // Tier 3: InboundShipment ASC
    await deps.acquireInboundShipmentLocks(tx, [targetShipmentId]);

    // Re-read authoritative locked records
    const line = await tx.supplierInvoiceLine.findUniqueOrThrow({
      where: { id: invoiceLineId },
      include: {
        invoice: true,
        landedCostClassification: true,
        landedCostAllocations: {
          where: { status: "ALLOCATED" },
          select: { id: true },
        },
      },
    });

    if (line.lineType !== "LANDED_COST" && line.lineType !== "IMPORT_VAT_BLOCKED") {
      throw new Error(
        `ERR_UNSUPPORTED_LINE_TYPE: Line type ${line.lineType} cannot be classified as landed cost.`
      );
    }

    if (line.invoice.status === "CANCELLED" || line.invoice.status === "REVERSED") {
      throw new Error(
        `ERR_INVOICE_STATUS_INVALID: Cannot classify line on ${line.invoice.status} invoice.`
      );
    }

    // Enforce D-4D-04 1:1 target shipment scope
    if (line.targetShipmentId && line.targetShipmentId !== targetShipmentId) {
      throw new Error(
        `ERR_MULTIPLE_SHIPMENT_SCOPE_FORBIDDEN: Invoice line already targets shipment ${line.targetShipmentId}; multi-shipment scope is prohibited.`
      );
    }
    if (
      line.landedCostClassification &&
      line.landedCostClassification.targetShipmentId !== targetShipmentId
    ) {
      throw new Error(
        `ERR_AMBIGUOUS_SHIPMENT_SCOPE: Classification already binds line to shipment ${line.landedCostClassification.targetShipmentId}.`
      );
    }

    const shipment = await tx.inboundShipment.findFirst({
      where: { id: targetShipmentId, businessId: input.businessId },
      include: {
        items: {
          include: {
            batch: {
              select: {
                id: true,
                hasCommencedSales: true,
                salesHistoryStatus: true,
              },
            },
          },
        },
      },
    });

    if (!shipment) {
      throw new Error(
        "ERR_SHIPMENT_NOT_FOUND: Target shipment not found or belongs to another business."
      );
    }
    if (shipment.status === "CANCELLED") {
      throw new Error("ERR_SHIPMENT_CANCELLED: Cannot classify landed cost against a cancelled shipment.");
    }

    const hasCommencedSalesOnShipment = (shipment.items || []).some(
      (si: any) => si.batch && si.batch.hasCommencedSales === true
    );

    const outcome = resolveClassificationOutcome({
      category,
      lineType: line.lineType,
      hasCommencedSalesOnShipment,
      isSupplierCreditAdjustment: Boolean(input.isSupplierCreditAdjustment),
      rationale: input.rationale,
    });

    const existing = line.landedCostClassification;
    assertValidClassificationTransition({
      previousStatus: existing?.status ?? null,
      nextStatus: outcome.status,
      nextCategory: outcome.category,
      hasAllocatedHistory: (line.landedCostAllocations || []).length > 0,
    });

    // Bind 1:1 targetShipmentId on SupplierInvoiceLine if unset
    if (!line.targetShipmentId) {
      await tx.supplierInvoiceLine.update({
        where: { id: invoiceLineId },
        data: { targetShipmentId },
      });
    }

    const now = new Date();
    const classification = existing
      ? await tx.landedCostClassification.update({
          where: { id: existing.id },
          data: {
            category: outcome.category,
            status: outcome.status,
            rationale: outcome.reason,
            classifiedById: actorId,
            classifiedAt: now,
          },
        })
      : await tx.landedCostClassification.create({
          data: {
            businessId: input.businessId,
            invoiceLineId,
            targetShipmentId,
            category: outcome.category,
            status: outcome.status,
            rationale: outcome.reason,
            classifiedById: actorId,
            classifiedAt: now,
          },
        });

    // Append-only classification event
    const event = await tx.landedCostClassificationEvent.create({
      data: {
        businessId: input.businessId,
        classificationId: classification.id,
        previousStatus: existing?.status ?? null,
        newStatus: outcome.status,
        previousCategory: existing?.category ?? null,
        newCategory: outcome.category,
        reason: outcome.reason,
        actorId,
      },
    });

    return {
      classification,
      event,
      outcome,
    };
  });
}

export async function evaluateLandedCostEligibilityCore(
  deps: LandedCostClassificationDeps,
  db: any,
  params: {
    businessId: string;
    invoiceLineId: string;
    isSupplierCreditAdjustment?: boolean;
  }
): Promise<EligibilityEvaluationResult> {
  await deps.ensureDefaultBusiness(params.businessId);

  const line = await db.supplierInvoiceLine.findUnique({
    where: { id: params.invoiceLineId },
    include: {
      invoice: true,
      landedCostClassification: {
        include: {
          targetShipment: {
            include: {
              items: {
                include: {
                  batch: {
                    select: {
                      id: true,
                      hasCommencedSales: true,
                      salesHistoryStatus: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!line || line.invoice?.businessId !== params.businessId) {
    throw new Error("ERR_INVOICE_LINE_NOT_FOUND: Supplier invoice line not found in this business.");
  }

  const blockingReasons: string[] = [];
  const cls = line.landedCostClassification;

  if (line.lineType === "IMPORT_VAT_BLOCKED") {
    blockingReasons.push("POL-4.2: Line is IMPORT_VAT_BLOCKED.");
  } else if (line.lineType !== "LANDED_COST") {
    blockingReasons.push(`Line type ${line.lineType} is not LANDED_COST.`);
  }

  if (line.lineType === "LANDED_COST" && line.debitAccountCode !== "1390") {
    blockingReasons.push(`LANDED_COST line must target account 1390, found ${line.debitAccountCode}.`);
  }

  if (params.isSupplierCreditAdjustment) {
    blockingReasons.push("POL-4.7: Supplier landed-cost credit adjustment requires manual review.");
  }

  if (!cls) {
    blockingReasons.push("Missing LandedCostClassification record.");
  } else {
    if (!ELIGIBLE_LANDED_COST_CATEGORIES.has(cls.category)) {
      blockingReasons.push(`Category ${cls.category} is not in the POL-4.5 eligible whitelist.`);
    }
    if (cls.status !== "ELIGIBLE_FOR_CAPITALIZATION") {
      blockingReasons.push(`Classification status is ${cls.status}, not ELIGIBLE_FOR_CAPITALIZATION.`);
    }
    if (!cls.targetShipmentId || (line.targetShipmentId && line.targetShipmentId !== cls.targetShipmentId)) {
      blockingReasons.push("D-4D-04: Ambiguous or missing 1:1 targetShipmentId.");
    }
    const shipment = cls.targetShipment;
    if (!shipment || shipment.businessId !== params.businessId) {
      blockingReasons.push("Target shipment missing or belongs to another business.");
    } else if (shipment.status === "CANCELLED") {
      blockingReasons.push("Target shipment is CANCELLED.");
    } else {
      const hasCommenced = (shipment.items || []).some(
        (si: any) => si.batch && si.batch.hasCommencedSales === true
      );
      if (hasCommenced) {
        blockingReasons.push("POL-4.1: Target shipment has batches with commenced sales.");
      }
    }
  }

  return {
    eligible: blockingReasons.length === 0,
    invoiceLineId: line.id,
    targetShipmentId: cls?.targetShipmentId ?? line.targetShipmentId ?? null,
    category: cls?.category ?? null,
    status: cls?.status ?? null,
    blockingReasons,
  };
}

export async function classifyLandedCostInvoiceLine(input: ClassifyLandedCostInput) {
  return classifyLandedCostInvoiceLineCore(DEFAULT_DEPS, prisma, input);
}

export async function evaluateLandedCostEligibility(params: {
  businessId: string;
  invoiceLineId: string;
  isSupplierCreditAdjustment?: boolean;
}) {
  return evaluateLandedCostEligibilityCore(DEFAULT_DEPS, prisma, params);
}
