/**
 * AVENCIA 2.0 — STRICT PESEWA DECIMAL PARSER (STAGE 4A)
 *
 * Accepted input grammar (after .toString().trim()):
 *   /^[+-]?\d+(?:\.\d{1,2})?$/
 *
 * Explicitly rejected:
 * - JavaScript `number` primitives (`typeof input === "number"`) -> UNSAFE_FLOAT_INPUT
 * - `null` or `undefined` -> NULL_OR_UNDEFINED_INPUT
 * - Empty or whitespace-only strings -> EMPTY_STRING_INPUT
 * - Scientific notation (`1e5`, `1E-2`) -> SCIENTIFIC_NOTATION_FORBIDDEN
 * - > 2 decimal places (`12.345`) -> UNSUPPORTED_PRECISION (no silent rounding/truncation)
 * - Negative values when `allowNegative` is false -> NEGATIVE_VALUE_FORBIDDEN
 * - Magnitude > maxMagnitudePesewas (default 10^14 pesewas) -> MAGNITUDE_EXCEEDED
 */

export const DEFAULT_MAX_MAGNITUDE_PESEWAS = 100_000_000_000_000n;

export interface DecimalParserOptions {
  readonly allowNegative?: boolean;
  readonly maxMagnitudePesewas?: bigint;
}

/**
 * Strictly parses a decimal monetary string (or Prisma.Decimal-like object with .toString())
 * into integer pesewas (`bigint`) without any floating-point arithmetic.
 */
export function parseDecimalToPesewasStrict(
  input: string | { toString(): string },
  options: DecimalParserOptions = {}
): bigint {
  const allowNegative = options.allowNegative ?? false;
  const maxMagnitude = options.maxMagnitudePesewas ?? DEFAULT_MAX_MAGNITUDE_PESEWAS;

  if (typeof input === "number") {
    throw new TypeError(
      "UNSAFE_FLOAT_INPUT: Financial conversion prohibits JavaScript Number primitives."
    );
  }

  if (input === null || input === undefined) {
    throw new TypeError("NULL_OR_UNDEFINED_INPUT: Monetary input cannot be null or undefined.");
  }

  if (typeof input !== "string" && typeof input.toString !== "function") {
    throw new TypeError("INVALID_INPUT_TYPE: Monetary input must be a string or Decimal-like object.");
  }

  const rawStr = input.toString().trim();
  if (rawStr === "") {
    throw new Error("EMPTY_STRING_INPUT: Monetary string cannot be empty.");
  }

  if (/[eE]/.test(rawStr)) {
    throw new Error(`SCIENTIFIC_NOTATION_FORBIDDEN: "${rawStr}" uses scientific notation.`);
  }

  const match = rawStr.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new Error(`INVALID_DECIMAL_FORMAT: "${rawStr}" is not a valid decimal monetary string.`);
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const wholeStr = match[2];
  const fractionStr = match[3] || "";

  if (fractionStr.length > 2) {
    throw new Error(
      `UNSUPPORTED_PRECISION: "${rawStr}" has ${fractionStr.length} decimal places (max 2).`
    );
  }

  const paddedFraction = (fractionStr + "00").slice(0, 2);
  const unsignedPesewas = BigInt(wholeStr) * 100n + BigInt(paddedFraction);
  const pesewas = unsignedPesewas === 0n ? 0n : unsignedPesewas * sign;

  if (pesewas < 0n && !allowNegative) {
    throw new Error(
      "NEGATIVE_VALUE_FORBIDDEN: Negative monetary values are not permitted in this context."
    );
  }

  const absPesewas = pesewas < 0n ? -pesewas : pesewas;
  if (absPesewas > maxMagnitude) {
    throw new Error(
      `MAGNITUDE_EXCEEDED: Value ${absPesewas} exceeds maximum limit of ${maxMagnitude} pesewas.`
    );
  }

  return pesewas;
}

/**
 * Formats integer pesewas (`bigint`) to a canonical 2-decimal GHS string without floats.
 */
export function formatPesewasToDecimalString(pesewas: bigint): string {
  const isNegative = pesewas < 0n;
  const abs = isNegative ? -pesewas : pesewas;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${isNegative ? "-" : ""}${whole}.${frac}`;
}
