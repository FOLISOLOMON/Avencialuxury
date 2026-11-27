/**
 * AVENCIA 2.0 — SALE IDEMPOTENCY MARKER, ACTIVE DEBT CHECK & AUTHORIZATION GUARDS
 *
 * Pure and dependency-injected core functions used by `src/lib/services/sales.ts`
 * for Condition 2 (DEF-02) and Condition 3 (DEF-03):
 * 1. Idempotency marker construction, sanitization, extraction, stripping, and notes merging.
 * 2. Active debt payment detection across both single-sale (`saleId`) and multi-sale FIFO
 *    (`allocationBreakdown`) payments while ignoring reversed debt payments.
 * 3. Business boundary and worker creator ownership guards for sale editing and cancellation requests.
 * 4. Side-effect-free concurrent idempotent replay guard (preventing duplicate `SALE_CREATED`
 *    audit logs, notifications, or stock deductions on concurrent replays).
 */

const IDEMP_MARKER_REGEX = /\[idemp:([a-zA-Z0-9_\-:./]+)\]/g;

/**
 * Sanitizes an idempotency key (removing brackets, whitespace, and control chars)
 * and builds the canonical `[idemp:<key>]` marker stored in `Sale.notes`.
 */
export function buildIdempotencyMarker(idempotencyKey?: string | null): string | null {
  if (!idempotencyKey || typeof idempotencyKey !== "string") return null;
  const sanitized = idempotencyKey
    .trim()
    .replace(/[^a-zA-Z0-9_\-:./]/g, "")
    .slice(0, 128);
  return sanitized ? `[idemp:${sanitized}]` : null;
}

/**
 * Extracts the first `[idemp:<key>]` marker present in a sale notes string.
 */
export function extractIdempotencyMarker(notes?: string | null): string | null {
  if (!notes || typeof notes !== "string") return null;
  const match = notes.match(/\[idemp:([a-zA-Z0-9_\-:./]+)\]/);
  return match ? match[0] : null;
}

/**
 * Removes `[idemp:<key>]` markers from a sale notes string for clean user-facing display.
 */
export function stripIdempotencyMarker(notes?: string | null): string | null {
  if (notes === null || notes === undefined) return null;
  const cleaned = String(notes)
    .replace(IDEMP_MARKER_REGEX, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || null;
}

/**
 * Updates user-facing sale notes while preserving any existing `[idemp:<key>]` marker.
 */
export function mergeNotesPreservingIdempotencyMarker(
  existingNotes?: string | null,
  newNotes?: string | null
): string | null {
  const existingMarker = extractIdempotencyMarker(existingNotes);
  const cleanUserNote = stripIdempotencyMarker(newNotes) || "";
  if (existingMarker) {
    return `${cleanUserNote} ${existingMarker}`.trim();
  }
  return cleanUserNote || null;
}

/**
 * Checks whether a sale has any active (non-reversed) DebtPayment allocations.
 * Checks both direct `saleId` linkage and multi-sale `allocationBreakdown` JSON.
 */
export async function hasActiveDebtPaymentsForSale(
  txOrPrisma: any,
  businessId: string,
  saleId: string,
  customerId?: string | null
): Promise<boolean> {
  const whereClause: any = {
    businessId,
    ...(customerId ? { customerId } : {}),
  };

  const payments = await txOrPrisma.debtPayment.findMany({
    where: whereClause,
    select: {
      id: true,
      saleId: true,
      amount: true,
      notes: true,
      allocationBreakdown: true,
    },
  });

  for (const dp of payments) {
    const numAmount =
      typeof dp.amount === "number"
        ? dp.amount
        : dp.amount && typeof dp.amount.toNumber === "function"
        ? dp.amount.toNumber()
        : Number(dp.amount || 0);
    if (numAmount <= 0) continue;
    if (dp.notes && dp.notes.includes("[REVERSED")) continue;
    const breakdown = dp.allocationBreakdown as any;
    if (breakdown && !Array.isArray(breakdown) && breakdown.reversed === true) continue;

    if (dp.saleId === saleId) {
      return true;
    }

    if (Array.isArray(breakdown)) {
      for (const entry of breakdown) {
        if (entry && entry.saleId === saleId && Number(entry.amountApplied) > 0) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Verifies business ownership and worker creator permissions for sale editing.
 */
export async function validateSaleEditAuthorization(params: {
  db: any;
  sale: any;
  businessId?: string;
  editor: { id: string; role: "OWNER" | "WORKER" | string };
  newCustomerId?: string | null;
  nowMs?: number;
}): Promise<{ hasActiveDebts: boolean }> {
  const { db, sale, businessId, editor, newCustomerId } = params;

  if (!sale || (businessId && sale.businessId !== businessId)) {
    throw new Error("Sale record not found");
  }
  if (sale.status === "VOIDED") {
    throw new Error("Voided sales cannot be edited");
  }
  if (sale.cancellationRequest?.status === "PENDING") {
    throw new Error("Cannot edit a sale with a pending cancellation request");
  }

  const hasActiveDebts = await hasActiveDebtPaymentsForSale(
    db,
    sale.businessId,
    sale.id,
    sale.customerId
  );

  if (editor.role === "WORKER") {
    if (!sale.creatorId || sale.creatorId !== editor.id) {
      throw new Error("Unauthorized: You can only edit sales that you created.");
    }

    const now = params.nowMs ?? Date.now();
    const createdAtMs = new Date(sale.createdAt).getTime();
    const elapsedMinutes = (now - createdAtMs) / (1000 * 60);

    if (elapsedMinutes > 30) {
      throw new Error(
        `Editing window expired. Sales can only be edited within 30 minutes of creation (${Math.round(
          elapsedMinutes
        )} minutes elapsed). Submit a cancellation request if corrections are required.`
      );
    }

    if (hasActiveDebts) {
      throw new Error(
        "This sale cannot be edited directly because payment transactions have already been recorded against it. Submit a cancellation request instead."
      );
    }
  }

  if (newCustomerId !== undefined && newCustomerId !== sale.customerId) {
    if (hasActiveDebts) {
      throw new Error(
        "Cannot change or remove the customer on a sale that has active debt payments recorded against it. Reverse the debt payment(s) first."
      );
    }
    const saleBalanceDue =
      typeof sale.balanceDue === "number"
        ? sale.balanceDue
        : sale.balanceDue && typeof sale.balanceDue.toNumber === "function"
        ? sale.balanceDue.toNumber()
        : Number(sale.balanceDue || 0);

    if (!newCustomerId && saleBalanceDue > 0) {
      throw new Error(
        "Cannot remove customer from a credit or partially paid sale with an outstanding balance."
      );
    }
    if (newCustomerId) {
      const targetCustomer = await db.customer.findFirst({
        where: { id: newCustomerId, businessId: sale.businessId },
        select: { id: true },
      });
      if (!targetCustomer) {
        throw new Error("Customer not found in this business");
      }
    }
  }

  return { hasActiveDebts };
}

/**
 * Verifies business ownership and worker creator permissions for sale cancellation requests.
 */
export function validateSaleCancellationRequestAuthorization(params: {
  sale: any;
  businessId?: string;
  requester: { id: string; role: "OWNER" | "WORKER" | string };
  reason: string;
}): void {
  const { sale, businessId, requester, reason } = params;

  if (!reason || !reason.trim()) {
    throw new Error("A clear cancellation reason is required.");
  }

  if (!sale || (businessId && sale.businessId !== businessId)) {
    throw new Error("Sale record not found.");
  }
  if (sale.status === "VOIDED") {
    throw new Error("This sale is already voided.");
  }

  if (requester.role === "WORKER") {
    if (!sale.creatorId || sale.creatorId !== requester.id) {
      throw new Error(
        "Unauthorized: Workers can only request cancellation for sales that they created."
      );
    }
  }

  if (sale.cancellationRequest) {
    if (sale.cancellationRequest.status === "PENDING") {
      throw new Error(
        "A cancellation request is already pending review by the owner for this sale."
      );
    }
    if (sale.cancellationRequest.status === "APPROVED") {
      throw new Error("This sale has already been approved for cancellation.");
    }
  }
}

/**
 * Coordinates pre-transaction and in-transaction idempotent sale execution,
 * ensuring post-transaction side effects (notifications, events, SALE_CREATED audit logs)
 * run ONLY when a new sale was actually created (`isIdempotentReplay === false`).
 */
export async function executeIdempotentSaleCreation<TSale extends { id: string }>(params: {
  businessId: string;
  idempotencyKey?: string | null;
  findExistingPreTx: (marker: string) => Promise<TSale | null>;
  runInTransaction: (marker: string | null) => Promise<{
    sale: TSale;
    isIdempotentReplay: boolean;
  }>;
  runPostCommitSideEffects: (sale: TSale) => Promise<void>;
}): Promise<TSale & { idempotentReplay?: boolean }> {
  const idempMarker = buildIdempotencyMarker(params.idempotencyKey);

  if (idempMarker) {
    const existingPre = await params.findExistingPreTx(idempMarker);
    if (existingPre) {
      return Object.assign(existingPre, { idempotentReplay: true });
    }
  }

  const txOutcome = await params.runInTransaction(idempMarker);
  if (txOutcome.isIdempotentReplay) {
    return Object.assign(txOutcome.sale, { idempotentReplay: true });
  }

  await params.runPostCommitSideEffects(txOutcome.sale);
  return txOutcome.sale;
}
