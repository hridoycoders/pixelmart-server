// SSLCOMMERZ Order Validation client & payment verification service tests
// for PixelMart Phase 6 Task 6.
// Run with: node test-payment-validation.mjs
//
// Section A: pure unit tests - no database, mocked gateway HTTP.
// Section B: verification service against a real MongoDB - SKIPPED when
//            MongoDB is unavailable (reported honestly, never claimed passed).

// Test configuration MUST be set before the modules that read env.js load.
process.env.SSLCOMMERZ_STORE_ID = "test_store_id";
process.env.SSLCOMMERZ_STORE_PASSWORD = "test_store_password";
process.env.SSLCOMMERZ_IS_SANDBOX = "true";

import mongoose from "mongoose";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";
import { parseTakaToPoisha, formatPoishaToTaka } from "./src/utils/money.js";

// Dynamic imports: env.js loads only after the test configuration above.
const {
  createSslcommerzClient,
  getValidationEndpoint,
  SSLCOMMERZ_VALIDATION_ENDPOINTS,
  SSLCOMMERZ_SESSION_ENDPOINTS,
} = await import("./src/services/sslcommerz.client.js");
const {
  verifyTransaction,
  verifyValidationResponse,
} = await import("./src/services/payment-verification.service.js");

let passed = 0;
let failed = 0;
const failures = [];

function assert(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    failures.push(`${section}: ${label}`);
    console.log(`FAIL: ${label}`);
  }
}

function expectCode(fn, code) {
  try {
    fn();
    return null;
  } catch (error) {
    return error.code === code ? error : null;
  }
}

async function expectAsyncError(fn, { statusCode, code } = {}) {
  try {
    await fn();
    return null;
  } catch (error) {
    if (statusCode !== undefined && error.statusCode !== statusCode) return null;
    if (code !== undefined && error.code !== code) return null;
    return error;
  }
}

const TEST_PASSWORD = "test_store_password";
const readyConfig = Object.freeze({
  storeId: "test_store_id",
  storePassword: TEST_PASSWORD,
  isSandbox: true,
  returnUrl: "http://localhost:5000/api/payment/success",
  failUrl: "http://localhost:5000/api/payment/failure",
  cancelUrl: "http://localhost:5000/api/payment/cancel",
  ipnUrl: "http://localhost:5000/api/payment/ipn",
  isReady: true,
});

// ============================================================
// A. UNIT TESTS (no database, mocked HTTP)
// ============================================================
let section = "A";
console.log("=== A. Unit tests (no database) ===");

// Endpoint selection
assert(
  getValidationEndpoint(true) === "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php",
  "Sandbox validation endpoint is the official URL"
);
assert(
  getValidationEndpoint(false) === "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php",
  "Production validation endpoint is the official URL"
);
assert(
  createSslcommerzClient({ fetchImpl: async () => ({}), config: { ...readyConfig, isSandbox: true } }).endpoint ===
    SSLCOMMERZ_SESSION_ENDPOINTS.sandbox &&
    createSslcommerzClient({ fetchImpl: async () => ({}), config: { ...readyConfig, isSandbox: false } }).endpoint ===
      SSLCOMMERZ_SESSION_ENDPOINTS.production,
  "Session endpoint selection remains unchanged by the validation client addition"
);

// Correct GET parameters
let capturedRequest = null;
const captureFetch = async (url, options) => {
  capturedRequest = { url, options };
  return { ok: true, status: 200, json: async () => ({ status: "VALID", val_id: "VAL1", tran_id: "T1", amount: "1.00", currency: "BDT", store_passwd: "echoed" }) };
};
const client = createSslcommerzClient({ fetchImpl: captureFetch, config: readyConfig });
const clientResponse = await client.validateTransaction({ val_id: "VAL1" });
assert(capturedRequest.options.method === "GET", "Validation uses HTTP GET");
assert(capturedRequest.url.startsWith("https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php?"), "Validation GET targets the sandbox endpoint");
const parsedQuery = new URL(capturedRequest.url).searchParams;
assert(
  parsedQuery.get("val_id") === "VAL1" &&
    parsedQuery.get("store_id") === "test_store_id" &&
    parsedQuery.get("store_passwd") === TEST_PASSWORD &&
    parsedQuery.get("format") === "json",
  "GET query includes val_id, store_id, store_passwd and format=json"
);
assert(
  clientResponse.store_passwd === undefined && !JSON.stringify(clientResponse).includes(TEST_PASSWORD),
  "Store password is stripped from returned validation data"
);

// Timeout
const hangingFetch = (_url, options) =>
  new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    });
  });
const timeoutClient = createSslcommerzClient({ fetchImpl: hangingFetch, timeoutMs: 25, config: readyConfig });
let timeoutError = null;
try {
  await timeoutClient.validateTransaction({ val_id: "VAL1" });
} catch (error) {
  timeoutError = error;
}
assert(timeoutError?.code === "GATEWAY_TIMEOUT", "Validation timeout raises GATEWAY_TIMEOUT");
assert(!String(timeoutError?.message).includes(TEST_PASSWORD), "Timeout error contains no credentials");

// Network error
const networkClient = createSslcommerzClient({ fetchImpl: async () => { throw new Error("ECONNREFUSED"); }, config: readyConfig });
let networkError = null;
try {
  await networkClient.validateTransaction({ val_id: "VAL1" });
} catch (error) {
  networkError = error;
}
assert(networkError?.code === "GATEWAY_NETWORK_ERROR", "Validation network failure handled");

// HTTP errors
for (const status of [400, 500]) {
  const httpClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: false, status }), config: readyConfig });
  let httpError = null;
  try {
    await httpClient.validateTransaction({ val_id: "VAL1" });
  } catch (error) {
    httpError = error;
  }
  assert(httpError?.code === "GATEWAY_HTTP_ERROR", `Validation HTTP ${status} handled`);
}

// Invalid JSON
const badJsonClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad"); } }), config: readyConfig });
let badJsonError = null;
try {
  await badJsonClient.validateTransaction({ val_id: "VAL1" });
} catch (error) {
  badJsonError = error;
}
assert(badJsonError?.code === "GATEWAY_INVALID_RESPONSE", "Validation invalid JSON rejected");

// Malformed (non-object) response
const malformedClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => "nope" }), config: readyConfig });
let malformedError = null;
try {
  await malformedClient.validateTransaction({ val_id: "VAL1" });
} catch (error) {
  malformedError = error;
}
assert(malformedError?.code === "GATEWAY_INVALID_RESPONSE", "Validation malformed response rejected");

// No automatic retry
let callCount = 0;
const failingFetch = async () => {
  callCount += 1;
  return { ok: false, status: 500 };
};
const noRetryClient = createSslcommerzClient({ fetchImpl: failingFetch, config: readyConfig });
try {
  await noRetryClient.validateTransaction({ val_id: "VAL1" });
} catch {
  // expected
}
assert(callCount === 1, "Validation request is not retried automatically");

// Taka -> poisha conversion (string arithmetic, no floating point)
assert(parseTakaToPoisha("1250.50") === 125050, '"1250.50" taka -> 125050 poisha');
assert(parseTakaToPoisha("1250.5") === 125050, '"1250.5" taka -> 125050 poisha');
assert(parseTakaToPoisha("1") === 100, '"1" taka -> 100 poisha');
assert(parseTakaToPoisha("0.01") === 1, '"0.01" taka -> 1 poisha');
assert(parseTakaToPoisha(1250.5) === 125050, "Numeric 1250.5 taka -> 125050 poisha");
assert(
  formatPoishaToTaka(parseTakaToPoisha("90071992547409.91")) === "90071992547409.91",
  "Round-trip conversion is exact for large safe values"
);
let conversionRejected = 0;
for (const bad of ["-1", "1e3", "12.345", "abc", "", "1.2.3", "90071992547409.92"]) {
  try {
    parseTakaToPoisha(bad);
  } catch {
    conversionRejected += 1;
  }
}
assert(conversionRejected === 7, "Malformed, negative, over-precise and unsafe amounts are rejected");

// Pure verification checks against fabricated persisted records
const orderId = new mongoose.Types.ObjectId();
const otherOrderId = new mongoose.Types.ObjectId();
const basePayment = {
  _id: new mongoose.Types.ObjectId(),
  order: orderId,
  buyer: "buyer_1",
  amount: 125050,
  currency: "BDT",
  sslcommerz_tran_id: "PMTEST0001",
  paymentStatus: "pending",
};
const baseOrder = {
  _id: orderId,
  buyer: "buyer_1",
  total: 125050,
  paymentStatus: "pending",
  orderStatus: "pending",
};
const validResponse = {
  status: "VALID",
  tran_id: "PMTEST0001",
  val_id: "VAL123",
  amount: "1250.50",
  currency: "BDT",
};
const check = (response, payment = basePayment, order = baseOrder, requestedValId = "VAL123") =>
  verifyValidationResponse({ response, requestedValId, payment, order });

assert(check(validResponse).amountPoisha === 125050, "VALID response accepted with exact poisha amount");
assert(check({ ...validResponse, status: "VALIDATED" }).status === "VALIDATED", "VALIDATED response accepted");
assert(expectCode(() => check({ ...validResponse, status: "INVALID_TRANSACTION" }), "ERR_TRANSACTION_INVALID") !== null, "INVALID_TRANSACTION rejected");
assert(expectCode(() => check({ ...validResponse, tran_id: "OTHER" }), "ERR_TRAN_ID_MISMATCH") !== null, "Wrong transaction ID rejected");
assert(expectCode(() => check({ ...validResponse, val_id: "" }), "ERR_VALIDATION_MALFORMED") !== null, "Missing val_id rejected");
assert(expectCode(() => check({ ...validResponse, val_id: "DIFFERENT" }), "ERR_VAL_ID_MISMATCH") !== null, "val_id mismatch rejected");
assert(expectCode(() => check({ ...validResponse, amount: "1250.51" }), "ERR_AMOUNT_MISMATCH") !== null, "Amount mismatch rejected");
assert(expectCode(() => check({ ...validResponse, amount: "12.5.0" }), "ERR_VALIDATION_MALFORMED") !== null, "Malformed amount rejected");
assert(expectCode(() => check({ ...validResponse, currency: "USD" }), "ERR_CURRENCY_MISMATCH") !== null, "Currency mismatch rejected");
assert(expectCode(() => check({ ...validResponse, currency: undefined }), "ERR_VALIDATION_MALFORMED") !== null, "Missing currency rejected");
assert(expectCode(() => check(validResponse, basePayment, { ...baseOrder, buyer: "other_buyer" }), "ERR_BUYER_MISMATCH") !== null, "Buyer mismatch rejected");
assert(expectCode(() => check(validResponse, { ...basePayment, order: otherOrderId }), "ERR_ORDER_MISMATCH") !== null, "Payment/Order relationship mismatch rejected");
assert(
  expectCode(() => check(validResponse, basePayment, { ...baseOrder, paymentStatus: "completed" }), "ERR_ORDER_ALREADY_PAID") !== null,
  "Transaction cannot be applied to an order already paid by another attempt"
);
assert(
  check(validResponse, { ...basePayment, paymentStatus: "completed" }, { ...baseOrder, paymentStatus: "completed" }).alreadyCompleted === true,
  "Already-completed payment re-verifies safely (alreadyCompleted reported)"
);

// ============================================================
// B. VERIFICATION SERVICE AGAINST REAL MONGODB
// ============================================================
section = "B";
console.log("\n=== B. Verification service tests against MongoDB ===");

const uri = process.env.MONGODB_URI?.trim() || "mongodb://127.0.0.1:27017";
let dbAvailable = false;

try {
  await mongoose.connect(uri, { dbName: "pixelmart_payment_validation_test", serverSelectionTimeoutMS: 3000 });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_validation_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed verification tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    await Order.deleteMany({});

    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer: "buyer_validation_test",
        items: [{ product: new mongoose.Types.ObjectId(), seller: "seller_v", quantity: 1, priceSnap: 125050, lineSubtotal: 125050 }],
        sellerAllocations: [{ sellerId: "seller_v", sellerSubtotal: 125050, allocatedCommission: 12505, sellerNetEarning: 112545 }],
        subtotal: 125050,
        platformCommission: 12505,
        sellerNetEarning: 112545,
        total: 125050,
        paymentStatus: "pending",
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id;
    }

    let tranCounter = 0;
    async function insertPayment(orderId, overrides = {}) {
      tranCounter += 1;
      return Payment.create({
        order: orderId,
        buyer: "buyer_validation_test",
        amount: 125050,
        currency: "BDT",
        paymentStatus: "pending",
        gateway: "sslcommerz",
        gateway_status: "pending",
        sslcommerz_tran_id: `PMVALID${String(tranCounter).padStart(4, "0")}`,
        ...overrides,
      });
    }

    const gatewayResponse = (payment, overrides = {}) => ({
      status: "VALID",
      tran_id: payment.sslcommerz_tran_id,
      val_id: "VAL_DB_1",
      amount: "1250.50",
      currency: "BDT",
      ...overrides,
    });

    const clientFor = (response) => ({ validateTransaction: async () => response });

    // Unknown Payment
    let e = await expectAsyncError(
      () => verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: clientFor({ status: "VALID", tran_id: "UNKNOWN_TXN", val_id: "VAL_DB_1", amount: "1.00", currency: "BDT" }) }),
      { statusCode: 404, code: "ERR_PAYMENT_NOT_FOUND" }
    );
    assert(e !== null, "Unknown Payment rejected with 404");

    // Missing Order
    const orphanPayment = await insertPayment(new mongoose.Types.ObjectId());
    e = await expectAsyncError(
      () => verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: clientFor(gatewayResponse(orphanPayment)) }),
      { statusCode: 404, code: "ERR_ORDER_NOT_FOUND" }
    );
    assert(e !== null, "Missing Order rejected with 404");

    // Verified success: no status mutation of Payment or Order
    const orderId = await insertOrder({});
    const payment = await insertPayment(orderId);
    const verified = await verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: clientFor(gatewayResponse(payment)) });
    assert(verified.verified === true && verified.gateway.amount === 125050, "Verified transaction returns a structured verified result");
    const paymentAfter = await Payment.findById(payment._id).lean();
    const orderAfter = await Order.findById(orderId).lean();
    assert(paymentAfter.paymentStatus === "pending" && paymentAfter.gateway_status === "pending", "Payment status is NOT mutated by verification");
    assert(orderAfter.paymentStatus === "pending" && orderAfter.orderStatus === "pending", "Order status is NOT mutated by verification");
    assert(!JSON.stringify(verified).includes(TEST_PASSWORD), "Verified result contains no gateway credentials");

    // Repeated validation: no duplicate effects
    const repeated = await verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: clientFor(gatewayResponse(payment)) });
    assert(
      repeated.verified === true &&
        (await Payment.countDocuments({ order: orderId })) === 1 &&
        (await Payment.findById(payment._id).lean()).paymentStatus === "pending",
      "Repeated validation has no duplicate effects"
    );

    // Already-completed transaction re-verified safely
    const completedOrderId = await insertOrder({ paymentStatus: "completed" });
    const completedPayment = await insertPayment(completedOrderId, { paymentStatus: "completed", gateway_status: "completed" });
    const reVerified = await verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: clientFor(gatewayResponse(completedPayment)) });
    assert(reVerified.alreadyCompleted === true, "Already-completed transaction reports existing verified state");
    assert(
      (await Payment.findById(completedPayment._id).lean()).paymentStatus === "completed" &&
        (await Payment.countDocuments({ order: completedOrderId })) === 1,
      "Re-verification of a completed transaction creates no duplicate effects"
    );

    // Validation outage must never mark the payment failed
    const outageOrderId = await insertOrder({});
    const outagePayment = await insertPayment(outageOrderId);
    const { GatewayError } = await import("./src/services/sslcommerz.client.js");
    e = await expectAsyncError(
      () => verifyTransaction({ val_id: "VAL_DB_1" }, { config: readyConfig, client: { validateTransaction: async () => { throw new GatewayError("GATEWAY_TIMEOUT", "timeout", { ambiguous: true }); } } }),
      { statusCode: 503, code: "ERR_VALIDATION_UNAVAILABLE" }
    );
    const outagePaymentAfter = await Payment.findById(outagePayment._id).lean();
    assert(
      e !== null && outagePaymentAfter.paymentStatus === "pending" && outagePaymentAfter.failure_reason === undefined,
      "Validation outage is not treated as a failed payment (no status change)"
    );

    // Config unavailable
    e = await expectAsyncError(
      () => verifyTransaction({ val_id: "VAL_DB_1" }, { config: { ...readyConfig, isReady: false } }),
      { statusCode: 503, code: "ERR_PAYMENT_UNAVAILABLE" }
    );
    assert(e !== null, "Missing payment configuration rejected with 503");

    // Missing val_id
    e = await expectAsyncError(() => verifyTransaction({}, { config: readyConfig, client: clientFor({}) }), { statusCode: 400, code: "ERR_INVALID_VAL_ID" });
    assert(e !== null, "Missing val_id rejected with 400");

    await Payment.deleteMany({});
    await Order.deleteMany({});
  } finally {
    await Payment.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

// ============================================================
// SUMMARY
// ============================================================
console.log("\n===================================");
console.log("Payment validation test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; database-backed verification tests were not run.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
