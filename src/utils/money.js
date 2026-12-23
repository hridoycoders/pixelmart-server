// Money helpers for PixelMart.
// All database amounts are integer BDT poisha (1 taka = 100 poisha).
// Conversion uses integer arithmetic only - never floating point.

/**
 * Returns true when the value is a valid positive amount in BDT poisha.
 * @param {unknown} poisha
 * @returns {boolean}
 */
export function isValidPoishaAmount(poisha) {
  return typeof poisha === "number" && Number.isSafeInteger(poisha) && poisha > 0;
}

/**
 * Format an integer BDT poisha amount as a taka string with exactly two decimals.
 * Uses integer arithmetic only (no floating point):
 *   125050 poisha -> "1250.50"
 *   100 poisha    -> "1.00"
 *   99 poisha     -> "0.99"
 *
 * @param {number} poisha - Non-negative safe integer in BDT poisha
 * @returns {string} Amount in BDT taka, e.g. "1250.50"
 * @throws {Error} If the amount is not a non-negative safe integer
 */
export function formatPoishaToTaka(poisha) {
  if (typeof poisha !== "number" || !Number.isSafeInteger(poisha)) {
    throw new Error("Amount must be a safe integer in BDT poisha");
  }
  if (poisha < 0) {
    throw new Error("Amount must be non-negative");
  }

  const taka = Math.floor(poisha / 100);
  const remainder = poisha % 100;

  return `${taka}.${String(remainder).padStart(2, "0")}`;
}

/**
 * Parse a gateway BDT taka amount (string or number, max two decimals) into
 * integer poisha using string arithmetic only - never floating point.
 *   "1250.50" -> 125050
 *   "1250.5"  -> 125050
 *   "1"       -> 100
 *
 * @param {string|number} value - Amount in BDT taka
 * @returns {number} Amount in BDT poisha (non-negative safe integer)
 * @throws {Error} If the amount is malformed, negative or unsafe
 */
export function parseTakaToPoisha(value) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error("Amount must be a string or number in BDT taka");
  }

  const text = String(value).trim();
  // Digits only, optional 1-2 decimal places. Rejects signs, exponents, spaces.
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error("Amount must be a non-negative BDT taka value with at most two decimals");
  }

  const [takaPart, decimalPart = ""] = text.split(".");
  const taka = Number(takaPart);
  const paisa = Number(decimalPart.padEnd(2, "0") || "0");

  if (!Number.isSafeInteger(taka) || !Number.isSafeInteger(paisa)) {
    throw new Error("Amount exceeds safe integer bounds");
  }

  const poisha = taka * 100 + paisa;
  if (!Number.isSafeInteger(poisha)) {
    throw new Error("Amount exceeds safe integer bounds");
  }
  return poisha;
}
