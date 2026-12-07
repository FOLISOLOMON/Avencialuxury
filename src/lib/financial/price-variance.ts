function pesewasToNumber(pesewas: bigint): number {
  return Number(pesewas) / 100;
}

export interface ComputePriceVarianceInput {
  receiptEstimatePesewas: bigint;
  actualInvoicePesewas: bigint;
  acceptedUnits: number;
  remainingUnitsAtMatch: number;
  currentRemainingCostPesewas: bigint;
}

export interface PriceVarianceJournalSpecLine {
  accountCode: "2120" | "1310" | "5110" | "2110";
  debitPesewas: bigint;
  creditPesewas: bigint;
  debit: number;
  credit: number;
  descriptionTag: string;
}

export interface PriceVarianceResult {
  receiptEstimatePesewas: bigint;
  actualInvoicePesewas: bigint;
  totalVariancePesewas: bigint;
  rawInventoryVariancePesewas: bigint;
  rawCogsVariancePesewas: bigint;
  inventoryVariancePesewas: bigint;
  cogsVariancePesewas: bigint;
  clampedExcessToCogsPesewas: bigint;
  newRemainingCostPesewas: bigint;
  journalLines: PriceVarianceJournalSpecLine[];
}

/**
 * Pure BigInt D-1.3 Purchase-Price Variance Engine (Stage 4C).
 *
 * Implements binding Product Owner decisions:
 * - Q1-A (Option 1): Truncate remaining-inventory variance toward zero; route exact residual to 5110 COGS.
 * - Q1-B (Option 1): Route sold & already-written-off variance to 5110 COGS (no 6150/6160 in Stage 4C).
 * - Q1-C (Approved): Clamp negative inventory adjustment so remainingCostPesewas >= 0; excess favorable variance to 5110 COGS.
 * - Q1-D (Approved): Single balanced journal: DR 2120, DR/CR 1310, DR/CR 5110, CR 2110.
 */
export function computePurchasePriceVariance(input: ComputePriceVarianceInput): PriceVarianceResult {
  if (input.receiptEstimatePesewas < BigInt(0)) {
    throw new Error("Receipt estimate pesewas cannot be negative");
  }
  if (input.actualInvoicePesewas <= BigInt(0)) {
    throw new Error("Actual invoice pesewas must be positive");
  }
  if (!Number.isInteger(input.acceptedUnits) || input.acceptedUnits <= 0) {
    throw new Error("Accepted units must be a positive integer");
  }
  if (
    !Number.isInteger(input.remainingUnitsAtMatch) ||
    input.remainingUnitsAtMatch < 0 ||
    input.remainingUnitsAtMatch > input.acceptedUnits
  ) {
    throw new Error(
      `Remaining units (${input.remainingUnitsAtMatch}) must be between 0 and acceptedUnits (${input.acceptedUnits})`
    );
  }
  if (input.currentRemainingCostPesewas < BigInt(0)) {
    throw new Error("Current remaining inventory cost cannot be negative");
  }

  const totalVariancePesewas = input.actualInvoicePesewas - input.receiptEstimatePesewas;

  // Q1-A: Truncate toward zero using BigInt division
  const rawInventoryVariancePesewas =
    (totalVariancePesewas * BigInt(input.remainingUnitsAtMatch)) / BigInt(input.acceptedUnits);
  const rawCogsVariancePesewas = totalVariancePesewas - rawInventoryVariancePesewas;

  // Q1-C: Clamp negative inventory variance so remainingCostPesewas >= 0
  let inventoryVariancePesewas = rawInventoryVariancePesewas;
  let clampedExcessToCogsPesewas = BigInt(0);

  if (input.currentRemainingCostPesewas + rawInventoryVariancePesewas < BigInt(0)) {
    inventoryVariancePesewas = -input.currentRemainingCostPesewas;
    clampedExcessToCogsPesewas = rawInventoryVariancePesewas - inventoryVariancePesewas;
  }

  const cogsVariancePesewas = rawCogsVariancePesewas + clampedExcessToCogsPesewas;
  const newRemainingCostPesewas = input.currentRemainingCostPesewas + inventoryVariancePesewas;

  if (inventoryVariancePesewas + cogsVariancePesewas !== totalVariancePesewas) {
    throw new Error("Internal Price Variance Invariant Violation: allocation sum != total variance");
  }
  if (newRemainingCostPesewas < BigInt(0)) {
    throw new Error("Internal Price Variance Invariant Violation: negative remaining inventory cost");
  }

  // Q1-D: Single balanced journal: DR 2120, DR/CR 1310, DR/CR 5110, CR 2110
  const journalLines: PriceVarianceJournalSpecLine[] = [];

  if (input.receiptEstimatePesewas > BigInt(0)) {
    journalLines.push({
      accountCode: "2120",
      debitPesewas: input.receiptEstimatePesewas,
      creditPesewas: BigInt(0),
      debit: pesewasToNumber(input.receiptEstimatePesewas),
      credit: 0,
      descriptionTag: "Clear GRNI estimate",
    });
  }

  if (inventoryVariancePesewas > BigInt(0)) {
    journalLines.push({
      accountCode: "1310",
      debitPesewas: inventoryVariancePesewas,
      creditPesewas: BigInt(0),
      debit: pesewasToNumber(inventoryVariancePesewas),
      credit: 0,
      descriptionTag: "Unfavorable purchase-price variance (remaining inventory)",
    });
  } else if (inventoryVariancePesewas < BigInt(0)) {
    const absInv = -inventoryVariancePesewas;
    journalLines.push({
      accountCode: "1310",
      debitPesewas: BigInt(0),
      creditPesewas: absInv,
      debit: 0,
      credit: pesewasToNumber(absInv),
      descriptionTag: "Favorable purchase-price variance (remaining inventory)",
    });
  }

  if (cogsVariancePesewas > BigInt(0)) {
    journalLines.push({
      accountCode: "5110",
      debitPesewas: cogsVariancePesewas,
      creditPesewas: BigInt(0),
      debit: pesewasToNumber(cogsVariancePesewas),
      credit: 0,
      descriptionTag: "Unfavorable purchase-price variance (sold/written-off COGS)",
    });
  } else if (cogsVariancePesewas < BigInt(0)) {
    const absCogs = -cogsVariancePesewas;
    journalLines.push({
      accountCode: "5110",
      debitPesewas: BigInt(0),
      creditPesewas: absCogs,
      debit: 0,
      credit: pesewasToNumber(absCogs),
      descriptionTag: "Favorable purchase-price variance (sold/written-off COGS)",
    });
  }

  journalLines.push({
    accountCode: "2110",
    debitPesewas: BigInt(0),
    creditPesewas: input.actualInvoicePesewas,
    debit: 0,
    credit: pesewasToNumber(input.actualInvoicePesewas),
    descriptionTag: "Recognized supplier invoice AP",
  });

  // Verify exact integer pesewa balance
  let debitTotal = BigInt(0);
  let creditTotal = BigInt(0);
  for (const line of journalLines) {
    debitTotal += line.debitPesewas;
    creditTotal += line.creditPesewas;
  }
  if (debitTotal !== creditTotal) {
    throw new Error(
      `Journal balance invariant failed: debits (${debitTotal}) != credits (${creditTotal})`
    );
  }

  return {
    receiptEstimatePesewas: input.receiptEstimatePesewas,
    actualInvoicePesewas: input.actualInvoicePesewas,
    totalVariancePesewas,
    rawInventoryVariancePesewas,
    rawCogsVariancePesewas,
    inventoryVariancePesewas,
    cogsVariancePesewas,
    clampedExcessToCogsPesewas,
    newRemainingCostPesewas,
    journalLines,
  };
}
