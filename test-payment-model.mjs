// Payment model integrity tests for PixelMart Phase 6 Task 3.1.
// Run with: node test-payment-model.mjs
//
// Two clearly separated sections:
//   A. Schema validation tests  - always run; no database required.
//   B. MongoDB unique-index integration tests - run only when a MongoDB
//      server is reachable; otherwise reported as SKIPPED (not passed).
//
// A schema declaration alone does NOT prove database enforcement of the
// unique indexes; only section B can verify that.

import mongoose from "mongoose";
import { Payment } from "./src/models/payment.model.js";

let passed = 0;
let failed = 0;
const failures = [];

function assert(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    failures.push(label);
    console.log(`FAIL: ${label}`);
  }
}

const validOrderId = new mongoose.Types.ObjectId();

/** Validate a candidate Payment and return its error map (empty when valid). */
async function errorsFor(fields) {
  const doc = new Payment(fields);
  try {
    await doc.validate();
    return {};
  } catch (error) {
    return error.errors || {};
  }
}

// ============================================================
// A. SCHEMA VALIDATION TESTS (no database required)
// ============================================================
console.log("=== A. Schema validation tests (no database) ===");

const base = { order: validOrderId, buyer: "buyer_test_1", amount: 100 };

// 1. Positive integer amount accepted
assert((await errorsFor({ ...base, amount: 5000 })).amount === undefined, "Positive integer amount (5000 poisha) accepted");

// 2. Zero amount rejected
assert((await errorsFor({ ...base, amount: 0 })).amount !== undefined, "Zero amount rejected");

// 3. Negative amount rejected
assert((await errorsFor({ ...base, amount: -100 })).amount !== undefined, "Negative amount rejected");

// 4. Decimal amount rejected
assert((await errorsFor({ ...base, amount: 100.5 })).amount !== undefined, "Decimal amount (100.5) rejected");

// 5. Unsafe integer / non-finite rejected
assert(
  (await errorsFor({ ...base, amount: Number.MAX_SAFE_INTEGER + 2 })).amount !== undefined,
  "Unsafe integer (MAX_SAFE_INTEGER + 2) rejected"
);
assert((await errorsFor({ ...base, amount: NaN })).amount !== undefined, "NaN amount rejected");
assert((await errorsFor({ ...base, amount: Infinity })).amount !== undefined, "Infinity amount rejected");

// 6. Invalid currency rejected (enum: BDT only)
assert((await errorsFor({ ...base, currency: "USD" })).currency !== undefined, 'Currency "USD" rejected (BDT only)');
const defaultCurrencyDoc = new Payment(base);
assert(
  defaultCurrencyDoc.currency === "BDT" && (await errorsFor(base)).currency === undefined,
  'Default currency is "BDT" and accepted'
);

// 7. Missing transaction IDs allowed for multiple attempts (schema-level).
//    Sparse uniqueness is enforced by MongoDB, verified in section B.
const attempt1 = await errorsFor(base);
const attempt2 = await errorsFor(base);
assert(
  Object.keys(attempt1).length === 0 && Object.keys(attempt2).length === 0,
  "Two attempts without transactionId/sslcommerz_tran_id both pass schema validation"
);

// 9a. Existing transactionId uniqueness declaration preserved (schema-level)
const txnPath = Payment.schema.path("transactionId");
assert(txnPath.options.unique === true && txnPath.options.sparse === true, "transactionId declares unique + sparse");

// Exactly one index on each identifier (no duplicate declarations)
const schemaIndexes = Payment.schema.indexes();
const tranIndexes = schemaIndexes.filter(([keys]) => keys.sslcommerz_tran_id === 1);
assert(
  tranIndexes.length === 1 && tranIndexes[0][1].unique === true && tranIndexes[0][1].sparse === true,
  "sslcommerz_tran_id has exactly one unique sparse index declaration"
);
const txnIndexes = schemaIndexes.filter(([keys]) => keys.transactionId === 1);
assert(
  txnIndexes.length === 1 && txnIndexes[0][1].unique === true && txnIndexes[0][1].sparse === true,
  "transactionId has exactly one unique sparse index declaration"
);

// 10. Multiple failed payment attempts for one order allowed (schema-level)
const failed1 = await errorsFor({ ...base, paymentStatus: "failed", gateway_status: "failed", failure_reason: "insufficient funds" });
const failed2 = await errorsFor({ ...base, paymentStatus: "failed", gateway_status: "failed", failure_reason: "gateway timeout" });
assert(
  Object.keys(failed1).length === 0 && Object.keys(failed2).length === 0,
  "Multiple failed attempts for the same order pass schema validation"
);

// 12. Sensitive gateway credentials are not part of the schema
const pathNames = Object.keys(Payment.schema.paths);
const sensitivePatterns = ["password", "store_password", "secret", "card", "cvv", "pin"];
assert(
  !pathNames.some((p) => sensitivePatterns.some((s) => p.toLowerCase().includes(s))),
  "Schema has no credential/card fields (no store password, card number, CVV or PIN paths)"
);

// Lifecycle fields are distinct
assert(
  Payment.schema.path("paymentStatus") !== undefined && Payment.schema.path("gateway_status") !== undefined,
  "Payment.paymentStatus and gateway_status are distinct fields"
);

// ============================================================
// B. MONGODB UNIQUE-INDEX INTEGRATION TESTS
// ============================================================
console.log("\n=== B. MongoDB unique-index integration tests ===");

const uri = process.env.MONGODB_URI?.trim() || "mongodb://127.0.0.1:27017";
let dbAvailable = false;

try {
  await mongoose.connect(uri, {
    dbName: "pixelmart_payment_integrity_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_integrity_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Unique-index enforcement was NOT integration-tested.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    // Ensure indexes are actually built in the database before testing enforcement
    await Payment.createIndexes();

    // 8. Duplicate sslcommerz_tran_id rejected by the real MongoDB unique index
    await Payment.create({ ...base, sslcommerz_tran_id: "TRAN_DUP_001" });
    let dupTranRejected = false;
    try {
      await Payment.create({ ...base, sslcommerz_tran_id: "TRAN_DUP_001" });
    } catch (error) {
      dupTranRejected = error.code === 11000;
    }
    assert(dupTranRejected, "Duplicate sslcommerz_tran_id rejected by MongoDB (E11000)");

    // 9b. Existing transactionId uniqueness preserved in the database
    await Payment.create({ ...base, transactionId: "TXN_DUP_001" });
    let dupTxnRejected = false;
    try {
      await Payment.create({ ...base, transactionId: "TXN_DUP_001" });
    } catch (error) {
      dupTxnRejected = error.code === 11000;
    }
    assert(dupTxnRejected, "Duplicate transactionId rejected by MongoDB (E11000)");

    // 7b. Multiple docs WITHOUT transaction IDs are allowed (sparse behavior)
    await Payment.create({ ...base });
    await Payment.create({ ...base });
    assert(true, "Two Payment docs without transactionId/sslcommerz_tran_id inserted successfully (sparse)");

    // 10b. Multiple failed attempts for one order are allowed in the database
    await Payment.create({ ...base, paymentStatus: "failed", gateway_status: "failed", sslcommerz_tran_id: "TRAN_FAIL_A" });
    await Payment.create({ ...base, paymentStatus: "failed", gateway_status: "failed", sslcommerz_tran_id: "TRAN_FAIL_B" });
    const failedCount = await Payment.countDocuments({ order: validOrderId, paymentStatus: "failed" });
    assert(failedCount === 2, "Two failed attempts for one order persisted (retries preserved)");

    // Legitimate retries with different tran_ids allowed
    await Payment.create({ ...base, sslcommerz_tran_id: "TRAN_RETRY_2" });
    assert(true, "Retry with a different sslcommerz_tran_id accepted");

    await Payment.deleteMany({});
  } finally {
    // Restricted MongoDB deployments (e.g. Atlas shared tiers) may not allow
    // dropDatabase; deleting the test documents is sufficient and safe.
    await Payment.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

// ============================================================
// SUMMARY
// ============================================================
console.log("\n===================================");
console.log("Payment model integrity test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; unique-index enforcement not integration-tested.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
