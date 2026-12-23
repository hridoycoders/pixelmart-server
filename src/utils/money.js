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
