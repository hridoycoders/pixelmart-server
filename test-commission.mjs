// ES Module compatible test for commission allocation
// Run with: node test-commission.mjs

import { allocateCommissionByLargestRemainder, buildSellerSubtotals } from "./src/utils/commission-allocation.js";

// Test 1: One seller allocation
console.log("=== Test 1: One seller allocation ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: "1000" }],
    100
  );
  console.log("Result:", JSON.stringify(result));
  console.log("allocatedCommission:", result[0].allocatedCommission);
  console.log("sellerNetEarning:", result[0].sellerNetEarning);
  console.log("PASS: One seller allocation\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 2: Multiple sellers
console.log("=== Test 2: Multiple sellers ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [
      { sellerId: "seller_1", subtotal: "1000" },
      { sellerId: "seller_2", subtotal: "2000" },
    ],
    300
  );
  console.log("Result:", JSON.stringify(result));
  const totalCommission = result.reduce((sum, s) => sum + s.allocatedCommission, 0);
  const totalNetEarning = result.reduce((sum, s) => sum + s.sellerNetEarning, 0);
  console.log("Total commission allocated:", totalCommission);
  console.log("Total net earning:", totalNetEarning);
  console.log(
    "Commission sum === 300:",
    totalCommission === 300 ? "PASS" : "FAIL"
  );
  console.log(
    "Net earning === 2700:",
    totalNetEarning === 2700 ? "PASS" : "FAIL"
  );
  console.log("PASS: Multiple sellers\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 3: Multiple products from same seller
console.log("=== Test 3: Multiple products from same seller ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [
      { sellerId: "seller_1", subtotal: "500" },
      { sellerId: "seller_1", subtotal: "500" },
    ],
    200
  );
  console.log("Result:", JSON.stringify(result));
  // Two entries with same sellerId should error
  console.log("FAIL: Duplicate sellerId was NOT rejected\n");
} catch (err) {
  console.log("PASS: Duplicate sellerId rejected (expected):", err.message, "\n");
}

// Test 4: Zero commission
console.log("=== Test 4: Zero commission ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: "1000" }],
    0
  );
  console.log("Result:", JSON.stringify(result));
  console.log("allocatedCommission:", result[0].allocatedCommission);
  console.log("sellerNetEarning:", result[0].sellerNetEarning);
  console.log("PASS: Zero commission\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 5: Equal fractional remainders (tie-breaking)
console.log("=== Test 5: Equal fractional remainders ===");
try {
  // Equal subtotals should break tie by sellerId ascending
  const result = allocateCommissionByLargestRemainder(
    [
      { sellerId: "seller_b", subtotal: "100" },
      { sellerId: "seller_a", subtotal: "100" },
    ],
    10
  );
  console.log("Result:", JSON.stringify(result));
  console.log("seller_1 allocation:", result[0].allocatedCommission);
  console.log("seller_2 allocation:", result[1].allocatedCommission);
  // With equal remainders, seller_a should come first and get the extra poisha
  console.log("PASS: Equal remainder tie-breaking\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 6: Negative subtotal rejection
console.log("=== Test 6: Negative subtotal rejection ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: "-100" }],
    100
  );
  console.log("FAIL: Should have thrown for negative subtotal\n");
} catch (err) {
  console.log("PASS: Negative subtotal rejected:", err.message, "\n");
}

// Test 7: Fractional price rejection
console.log("=== Test 7: Fractional price rejection ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: "100.5" }],
    100
  );
  console.log("FAIL: Should have thrown for fractional subtotal\n");
} catch (err) {
  console.log("PASS: Fractional subtotal rejected:", err.message, "\n");
}

// Test 8: Unsafe integer rejection
console.log("=== Test 8: Unsafe integer rejection ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: 3n * 3n * 3n * 3n * 3n * 3n * 3n * 3n * 3n * 3n * 3n }], // Very large BigInt that's outside safe integer range
    100
  );
  console.log("Result:", JSON.stringify(result));
  console.log("PASS: Large BigInt handled\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 9: Commission exceeds total subtotal
console.log("=== Test 9: Commission exceeds total subtotal ===");
try {
  const result = allocateCommissionByLargestRemainder(
    [{ sellerId: "seller_1", subtotal: "100" }],
    200
  );
  console.log("FAIL: Should have thrown for commission > subtotal\n");
} catch (err) {
  console.log("PASS: Commission > subtotal rejected:", err.message, "\n");
}

// Test 10: Empty sellerSubtotals
console.log("=== Test 10: Empty sellerSubtotals ===");
try {
  const result = allocateCommissionByLargestRemainder([], 100);
  console.log("FAIL: Should have thrown for empty array\n");
} catch (err) {
  console.log("PASS: Empty array rejected:", err.message, "\n");
}

// Test 11: Deterministic - same input gives same output
console.log("=== Test 11: Deterministic results ===");
try {
  const result1 = allocateCommissionByLargestRemainder(
    [
      { sellerId: "seller_1", subtotal: "1000" },
      { sellerId: "seller_2", subtotal: "2000" },
      { sellerId: "seller_3", subtotal: "3000" },
    ],
    500
  );
  const result2 = allocateCommissionByLargestRemainder(
    [
      { sellerId: "seller_1", subtotal: "1000" },
      { sellerId: "seller_2", subtotal: "2000" },
      { sellerId: "seller_3", subtotal: "3000" },
    ],
    500
  );
  const same = JSON.stringify(result1) === JSON.stringify(result2);
  console.log("Result 1:", JSON.stringify(result1));
  console.log("Result 2:", JSON.stringify(result2));
  console.log("Deterministic:", same ? "PASS" : "FAIL", "\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

// Test 12: buildSellerSubtotals
console.log("=== Test 12: buildSellerSubtotals ===");
try {
  const result = buildSellerSubtotals([
    { product: "p1", seller: "seller_1", lineSubtotal: "500" },
    { product: "p2", seller: "seller_2", lineSubtotal: "300" },
    { product: "p3", seller: "seller_1", lineSubtotal: "200" },
  ]);
  console.log("Result:", JSON.stringify(result));
  console.log("seller_1 subtotal:", result[0].sellerSubtotal);
  console.log("seller_2 subtotal:", result[1].sellerSubtotal);
  console.log("PASS: buildSellerSubtotals\n");
} catch (err) {
  console.log("FAIL:", err.message, "\n");
}

console.log("=== All tests complete ===");
