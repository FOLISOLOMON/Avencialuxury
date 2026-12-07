/**
 * AVENCIA 2.0 — PURE-BIGINT HARE-NIEMEYER ALLOCATION ENGINE (STAGE 4A)
 *
 * Implements deterministic integer-pesewa proportional allocation using the
 * Hare-Niemeyer Largest-Remainder Method with pure BigInt arithmetic.
 *
 * Invariants:
 * - Zero floating-point arithmetic.
 * - Exact conservation: sum(allocatedPesewas) === totalAmountPesewas.
 * - Deterministic tie-breaking: remainder DESC, then target id ASC (codepoint order).
 * - Rejects duplicate IDs, negative/zero total weights, negative totals, and commenced batches.
 */

export interface HareNiemeyerTargetInput {
  readonly id: string;
  readonly weight: bigint;
  readonly hasCommencedSales?: boolean;
}

export interface HareNiemeyerAllocationItem {
  readonly id: string;
  readonly weight: bigint;
  readonly quotaPesewas: bigint;
  readonly remainder: bigint;
  readonly receivedResidual: boolean;
  readonly allocatedPesewas: bigint;
}

export interface HareNiemeyerAllocationResult {
  readonly totalAmountPesewas: bigint;
  readonly totalWeight: bigint;
  readonly residualPesewas: bigint;
  readonly items: readonly HareNiemeyerAllocationItem[];
}

/**
 * Allocates `totalAmountPesewas` proportionally across `targets` using pure BigInt
 * Hare-Niemeyer largest-remainder distribution.
 */
export function allocateHareNiemeyerPesewas(
  totalAmountPesewas: bigint,
  targets: readonly HareNiemeyerTargetInput[]
): HareNiemeyerAllocationResult {
  if (typeof totalAmountPesewas !== "bigint") {
    throw new TypeError("INVALID_TOTAL_TYPE: totalAmountPesewas must be a bigint.");
  }
  if (totalAmountPesewas < 0n) {
    throw new Error("INVALID_TOTAL_AMOUNT: totalAmountPesewas cannot be negative.");
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("TARGETS_EMPTY: At least one allocation target is required.");
  }

  const seenIds = new Set<string>();
  let totalWeight = 0n;

  for (const target of targets) {
    if (typeof target.id !== "string" || target.id.trim() === "") {
      throw new Error("INVALID_TARGET_ID: Target id must be a non-empty string.");
    }
    const normalizedId = target.id.trim();
    if (seenIds.has(normalizedId)) {
      throw new Error(`DUPLICATE_TARGET_ID: Duplicate target id "${normalizedId}".`);
    }
    seenIds.add(normalizedId);

    if (typeof target.weight !== "bigint" || target.weight < 0n) {
      throw new Error(`INVALID_WEIGHT: Weight for "${normalizedId}" must be a non-negative bigint.`);
    }
    if (target.hasCommencedSales === true) {
      throw new Error(
        `COMMENCED_BATCH_ALLOCATION_FORBIDDEN: Target "${normalizedId}" has commenced sales and cannot be allocated.`
      );
    }

    totalWeight += target.weight;
  }

  if (totalWeight <= 0n) {
    throw new Error("ZERO_TOTAL_WEIGHT: Sum of target weights must be greater than zero.");
  }

  let sumQuotas = 0n;
  const working = targets.map((target) => {
    const id = target.id.trim();
    const numerator = totalAmountPesewas * target.weight;
    const quotaPesewas = numerator / totalWeight;
    const remainder = numerator % totalWeight;
    sumQuotas += quotaPesewas;
    return {
      id,
      weight: target.weight,
      quotaPesewas,
      remainder,
      receivedResidual: false,
      allocatedPesewas: quotaPesewas,
    };
  });

  const residualPesewas = totalAmountPesewas - sumQuotas;

  const rankedIndices = working
    .map((item, index) => ({ index, remainder: item.remainder, id: item.id }))
    .sort((a, b) => {
      if (b.remainder !== a.remainder) {
        return b.remainder > a.remainder ? 1 : -1;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  const residualCount = Number(residualPesewas);
  for (let i = 0; i < residualCount; i++) {
    const idx = rankedIndices[i].index;
    working[idx].receivedResidual = true;
    working[idx].allocatedPesewas += 1n;
  }

  let checksum = 0n;
  for (const item of working) {
    checksum += item.allocatedPesewas;
  }
  if (checksum !== totalAmountPesewas) {
    throw new Error(
      `CONSERVATION_VIOLATION: Allocated sum ${checksum} does not equal total ${totalAmountPesewas}.`
    );
  }

  return {
    totalAmountPesewas,
    totalWeight,
    residualPesewas,
    items: working,
  };
}
