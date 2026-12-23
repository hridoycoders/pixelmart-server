// JSDoc: Phase 3.1.1 Multi-vendor commission allocation using largest-remainder method
// BigInt is used for intermediate proportional calculations to avoid JavaScript safe-integer overflow.

/**
 * Allocate platform commission across sellers using the largest-remainder method.
 *
 * @param {Array<{ sellerId: string, subtotal: number | string | BigInt }>} sellerSubtotals
 *   Array of objects containing sellerId and subtotal.
 *   sellerId must be a non-empty string.
 *   subtotal must be a non-negative number, string representation of integer, or BigInt.
 *   Duplicate sellerId values will cause an error.
 *
 * @param {number | string | BigInt} commission
 *   Global platform commission amount in poisha.
 *   Must be a non-negative safe integer.
 *
 * @returns {Array<{ sellerId: string, sellerSubtotal: number, allocatedCommission: number, sellerNetEarning: number }>}
 *   Array of seller allocations.
 *   - sellerId: the seller's user ID string.
 * - sellerSubtotal: the seller's total subtotal in poisha (as Number).
 * - allocatedCommission: the commission allocated to this seller in poisha.
 * - sellerNetEarning: the seller's earnings after commission (subtotal - commission) in poisha.
 *
 * @throws {Error}
 *   If sellerSubtotals is empty, contains duplicate sellerIds, negative subtotals,
 *   non-safe-integer values, or if commission exceeds total subtotal.
 *
 * @example
 * const sellerSubtotals = [
 *   { sellerId: "seller_1", subtotal: "1000" },
 *   { sellerId: "seller_2", subtotal: "2000" }
 * ];
 * const commission = 300;
 * const allocations = allocateCommissionByLargestRemainder(sellerSubtotals, commission);
// allocations[0].allocatedCommission + allocations[1].allocatedCommission === 300
// allocations[0].sellerNetEarning + allocations[1].sellerNetEarning === 1000 + 2000 - 300 = 2700
 */
export function allocateCommissionByLargestRemainder(sellerSubtotals, commission) {
  // ---- Input validation ----
  if (!Array.isArray(sellerSubtotals) || sellerSubtotals.length === 0) {
    throw new Error("sellerSubtotals must be a non-empty array");
  }

  // Check for duplicate sellerIds and validate each item
  const sellerIdSet = new Set();
  const validatedSellerSubtotals = [];

  for (const item of sellerSubtotals) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Each sellerSubtotal must be a non-null object");
    }
    if (!item.sellerId || typeof item.sellerId !== "string") {
      throw new Error("Each sellerSubtotal must have a valid sellerId string");
    }
    if (sellerIdSet.has(item.sellerId)) {
      throw new Error(`Duplicate sellerId found: ${item.sellerId}`);
    }
    sellerIdSet.add(item.sellerId);

    const subtotal = item.subtotal;
    if (subtotal === undefined || subtotal === null) {
      throw new Error("subtotal must be provided for each seller");
    }

    // Convert subtotal to BigInt, validating it's a non-negative safe integer
    let subtotalBigInt;
    if (typeof subtotal === "number") {
      if (!Number.isSafeInteger(subtotal) || subtotal < 0) {
        throw new Error("subtotal must be a non-negative safe integer");
      }
      subtotalBigInt = BigInt(subtotal);
    } else if (typeof subtotal === "string") {
      const parsed = BigInt(subtotal);
      if (parsed < 0n) {
        throw new Error("subtotal must be non-negative");
      }
      subtotalBigInt = parsed;
    } else if (typeof subtotal === "bigint") {
      if (subtotal < 0n) {
        throw new Error("subtotal must be non-negative");
      }
      subtotalBigInt = subtotal;
    } else {
      throw new Error("subtotal must be a number, string, or BigInt");
    }

    validatedSellerSubtotals.push({
      sellerId: item.sellerId,
      subtotalBigInt: subtotalBigInt, // actual seller subtotal
    });
  }

  // Validate commission
  let commissionBigInt;
  if (typeof commission === "number") {
    if (!Number.isSafeInteger(commission) || commission < 0) {
      throw new Error("commission must be a non-negative safe integer");
    }
    commissionBigInt = BigInt(commission);
  } else if (typeof commission === "string") {
    const parsed = BigInt(commission);
    if (parsed < 0n) {
      throw new Error("commission must be non-negative");
    }
    commissionBigInt = parsed;
  } else if (typeof commission === "bigint") {
    if (commission < 0n) {
      throw new Error("commission must be non-negative");
    }
    commissionBigInt = commission;
  } else {
    throw new Error("commission must be a number, string, or BigInt");
  }

  // ---- Calculate total subtotal ----
  let totalSubtotalBigInt = BigInt(0n);
  for (const item of validatedSellerSubtotals) {
    totalSubtotalBigInt += item.subtotalBigInt;
  }

  // ---- Check that commission does not exceed total subtotal ----
  if (commissionBigInt > totalSubtotalBigInt) {
    throw new Error("Commission cannot exceed total subtotal");
  }

  // ---- Calculate exact commission shares for each seller ----
  // Using BigInt for precision: (subtotal * commission) / totalSubtotal
  const sellerShares = [];

  for (const item of validatedSellerSubtotals) {
    const sellerId = item.sellerId;
    const sellerSubtotalBigInt = item.subtotalBigInt; // actual seller subtotal

    // Exact share calculation: (subtotal * commission) / totalSubtotal
    const exactShareBigInt = (sellerSubtotalBigInt * commissionBigInt) / totalSubtotalBigInt;

    // Floor share: largest integer <= exact share (as Number)
    const exactShareNum = Number(exactShareBigInt);
    const floorShare = Math.floor(exactShareNum);

    // Fractional remainder: exact share - floor share
    const fractionalRemainder = exactShareNum - floorShare;

    sellerShares.push({
      sellerId,
      subtotalBigInt: sellerSubtotalBigInt, // actual seller subtotal
      exactShareBigInt,
      exactShareNum,
      floorShare,
      fractionalRemainder,
    });
  }

  // ---- Initially allocate floor shares ----
  const allocated = {};
  for (const share of sellerShares) {
    allocated[share.sellerId] = share.floorShare;
  }

  // ---- Calculate total already allocated ----
  let totalAllocated = BigInt(0n);
  for (const sellerId of Object.keys(allocated)) {
    const shareValue = allocated[sellerId];
    if (typeof shareValue !== "number" || !Number.isInteger(shareValue)) {
      throw new Error(`Allocated commission for ${sellerId} is not an integer: ${shareValue}`);
    }
    totalAllocated += BigInt(shareValue);
  }

  // ---- Calculate remainder (poisha remaining to distribute) ----
  const remainder = Number(commissionBigInt - totalAllocated);

  // ---- Distribute remainder to sellers with largest fractional remainders ----
  // Sort sellers by fractional remainder descending, then by sellerId ascending for ties
  const sortedSellerIds = [...sellerShares]
    .sort((a, b) => {
      if (b.fractionalRemainder > a.fractionalRemainder) return 1;
      if (b.fractionalRemainder < a.fractionalRemainder) return -1;
      // Tie-break by sellerId ascending (lexicographic)
      return a.sellerId < b.sellerId ? -1 : a.sellerId > b.sellerId ? 1 : 0;
    })
    .map((share) => share.sellerId);

  // Distribute one poisha to each seller in sorted order, up to the remainder count
  for (let i = 0; i < remainder; i++) {
    const sellerId = sortedSellerIds[i % sortedSellerIds.length];
    if (allocated[sellerId] !== undefined) {
      allocated[sellerId] = Number(BigInt(allocated[sellerId]) + 1n);
    }
  }

  // ---- Build result ----
  const result = [];
  for (const sellerId of Object.keys(allocated)) {
    const share = sellerShares.find((s) => s.sellerId === sellerId);
    if (!share) {
      throw new Error(`No share found for sellerId: ${sellerId}`);
    }
    const sellerSubtotalVal = Number(share.subtotalBigInt); // actual seller subtotal from validation
    result.push({
      sellerId,
      sellerSubtotal: sellerSubtotalVal,
      allocatedCommission: allocated[sellerId],
      sellerNetEarning: sellerSubtotalVal - allocated[sellerId],
    });
  }

  // ---- Verification ----
  const totalAllocatedCheck = result.reduce(
    (sum, s) => sum + s.allocatedCommission,
    0
  );
  if (totalAllocatedCheck !== commission) {
    throw new Error(
      `Commission allocation sum (${totalAllocatedCheck}) does not equal global commission (${commission})`
    );
  }

  const totalNetEarningCheck = result.reduce(
    (sum, s) => sum + s.sellerNetEarning,
    0
  );
  const expectedNetEarning = Number(totalSubtotalBigInt - commissionBigInt);
  if (totalNetEarningCheck !== expectedNetEarning) {
    throw new Error(
      `Seller net earnings (${totalNetEarningCheck}) do not equal total subtotal minus commission (${expectedNetEarning})`
    );
  }

  return result;
}

/**
 * Build seller subtotals from order items.
 *
 * @param {Array<{ product: string, seller: string, lineSubtotal: number | string | BigInt }>} items
 *   Array of order items with sellerId and lineSubtotal.
 * @returns {Array<{ sellerId: string, sellerSubtotal: number }>}
 *   Array of seller subtotals in poisha.
 */
export function buildSellerSubtotals(items) {
  if (!Array.isArray(items)) {
    throw new Error("items must be an array");
  }

  const sellerMap = new Map();

  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Each item must be a non-null object");
    }
    const sellerId = item.seller;
    const lineSubtotal = item.lineSubtotal;

    if (!sellerId || typeof sellerId !== "string") {
      throw new Error("Each item must have a valid sellerId string");
    }

    // Convert lineSubtotal to BigInt
    let lineSubtotalBigInt;
    if (typeof lineSubtotal === "number") {
      if (!Number.isSafeInteger(lineSubtotal) || lineSubtotal < 0) {
        throw new Error("lineSubtotal must be a non-negative safe integer");
      }
      lineSubtotalBigInt = BigInt(lineSubtotal);
    } else if (typeof lineSubtotal === "string") {
      const parsed = BigInt(lineSubtotal);
      if (parsed < 0n) {
        throw new Error("lineSubtotal must be non-negative");
      }
      lineSubtotalBigInt = parsed;
    } else if (typeof lineSubtotal === "bigint") {
      if (lineSubtotal < 0n) {
        throw new Error("lineSubtotal must be non-negative");
      }
      lineSubtotalBigInt = lineSubtotal;
    } else {
      throw new Error("lineSubtotal must be a number, string, or BigInt");
    }

    if (!sellerMap.has(sellerId)) {
      sellerMap.set(sellerId, BigInt(0n));
    }
    sellerMap.set(sellerId, sellerMap.get(sellerId) + lineSubtotalBigInt);
  }

  return Array.from(sellerMap.entries()).map(([sellerId, subtotal]) => ({
    sellerId,
    sellerSubtotal: Number(subtotal),
  }));
}
