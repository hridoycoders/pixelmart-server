// SSLCOMMERZ gateway client & payment session service tests (Phase 6 Task 4).
// Run with: node test-payment-session.mjs
//
// Section A: pure unit tests - no database, mocked gateway HTTP.
// Section B: service tests requiring MongoDB - SKIPPED when MongoDB is
//            unavailable (reported honestly, never claimed as passed).

import mongoose from "mongoose";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";
import { env } from "./src/config/env.js";
import { formatPoishaToTaka, isValidPoishaAmount } from "./src/utils/money.js";
import {
  createSslcommerzClient,
  getSessionEndpoint,
  GatewayError,
  SSLCOMMERZ_SESSION_ENDPOINTS,
} from "./src/services/sslcommerz.client.js";
import {
  buildSessionParams,
  generateTranId,
  initiatePaymentSession,
  MAX_TRAN_ID_LENGTH,
  validateCustomer,
  validateSessionResponse,
} from "./src/services/payment-session.service.js";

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

async function expectError(fn, { statusCode, code } = {}) {
  try {
    await fn();
    return null;
  } catch (error) {
    if (statusCode !== undefined && error.statusCode !== statusCode) return null;
    if (code !== undefined && error.code !== code) return null;
    return error;
  }
}

const TEST_PASSWORD = "TEST_STORE_PASSWORD_SECRET";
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
const validCustomer = {
  name: "Test Buyer",
  email: "buyer@example.com",
  phone: "01700000000",
  address1: "1 Test Street",
  city: "Dhaka",
};

// ============================================================
// A. PURE UNIT TESTS (no database, mocked gateway HTTP)
// ============================================================
let section = "A";
console.log("=== A. Unit tests (no database) ===");

// 7. Poisha -> taka conversion
assert(formatPoishaToTaka(125050) === "1250.50", '125050 poisha -> "1250.50"');
assert(formatPoishaToTaka(100) === "1.00", '100 poisha -> "1.00"');
assert(formatPoishaToTaka(99) === "0.99", '99 poisha -> "0.99"');
assert(formatPoishaToTaka(0) === "0.00", '0 poisha -> "0.00"');
assert(formatPoishaToTaka(Number.MAX_SAFE_INTEGER) === "90071992547409.91", "MAX_SAFE_INTEGER converts exactly");
let conversionRejected = 0;
for (const bad of [-1, 1.5, NaN, Infinity, "100", Number.MAX_SAFE_INTEGER + 2]) {
  try {
    formatPoishaToTaka(bad);
  } catch {
    conversionRejected += 1;
  }
}
assert(conversionRejected === 6, "Invalid amounts rejected before conversion (-1, 1.5, NaN, Infinity, string, unsafe)");
assert(
  isValidPoishaAmount(100) && !isValidPoishaAmount(0) && !isValidPoishaAmount(-5) && !isValidPoishaAmount(1.5),
  "isValidPoishaAmount accepts positive safe integers only"
);

// 8/9. Endpoint selection
assert(
  getSessionEndpoint(true) === "https://sandbox.sslcommerz.com/gwprocess/v4/api.php",
  "Sandbox endpoint selection uses the official v4 endpoint"
);
assert(
  getSessionEndpoint(false) === "https://securepay.sslcommerz.com/gwprocess/v4/api.php",
  "Production endpoint selection uses the official v4 endpoint"
);
assert(
  createSslcommerzClient({ fetchImpl: async () => ({}), config: { ...readyConfig, isSandbox: false } }).endpoint ===
    SSLCOMMERZ_SESSION_ENDPOINTS.production &&
    createSslcommerzClient({ fetchImpl: async () => ({}), config: { ...readyConfig, isSandbox: true } }).endpoint ===
      SSLCOMMERZ_SESSION_ENDPOINTS.sandbox,
  "Client selects endpoint explicitly from config.isSandbox"
);

// 1. Payment configuration unavailable (no DB touched, no client needed)
const configError = await expectError(
  () => initiatePaymentSession({ buyerId: "buyer_1", orderId: new mongoose.Types.ObjectId().toString(), customer: validCustomer }, { config: { ...readyConfig, isReady: false } }),
  { statusCode: 503, code: "ERR_PAYMENT_UNAVAILABLE" }
);
assert(configError !== null, "Payment configuration unavailable -> 503 ERR_PAYMENT_UNAVAILABLE");

// Customer data validation (clear error, never fabricated)
let customerError = null;
try {
  validateCustomer({ name: "Only Name" });
} catch (error) {
  customerError = error;
}
assert(
  customerError?.statusCode === 400 && customerError?.code === "ERR_INVALID_CUSTOMER",
  "Missing customer data -> 400 ERR_INVALID_CUSTOMER (no fabricated details)"
);
const normalizedCustomer = validateCustomer(validCustomer);
assert(normalizedCustomer.country === "Bangladesh", "Country defaults to Bangladesh (documented platform assumption)");

// 10/11. Session params: BDT, amount from persisted order, tran_id, internal ref
const fakeOrder = { _id: new mongoose.Types.ObjectId(), total: 12345, items: [{ quantity: 1 }, { quantity: 2 }] };
const fakePayment = { _id: new mongoose.Types.ObjectId(), sslcommerz_tran_id: "PMTEST123" };
const params = buildSessionParams({ order: fakeOrder, payment: fakePayment, customer: normalizedCustomer, config: readyConfig });
assert(params.currency === "BDT", "Gateway request uses currency BDT");
assert(params.total_amount === "123.45", "Gateway total_amount comes from persisted order total (12345 poisha -> 123.45)");
assert(params.tran_id === "PMTEST123", "Gateway tran_id comes from the persisted payment attempt");
assert(params.value_a === String(fakePayment._id), "Internal payment reference sent via value_a");
assert(params.num_of_item === 3, "num_of_item derived from order item quantities");
assert(params.shipping_method === "NO" && params.product_profile === "non-physical-goods", "Digital product profile used");
assert(
  params.success_url === readyConfig.returnUrl && params.fail_url === readyConfig.failUrl && params.cancel_url === readyConfig.cancelUrl,
  "Callback URLs come from validated backend configuration"
);

// 12/13/14. Session response validation
assert(validateSessionResponse({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/pay/1", sessionkey: "SK1" }).ok === true, "Successful response with GatewayPageURL accepted");
const missingUrl = validateSessionResponse({ status: "SUCCESS" });
assert(missingUrl.ok === false && missingUrl.ambiguous === true, "Missing GatewayPageURL rejected as ambiguous (session may exist)");
const badProtocol = validateSessionResponse({ status: "SUCCESS", GatewayPageURL: "javascript:alert(1)" });
assert(badProtocol.ok === false && badProtocol.ambiguous === true, "Invalid GatewayPageURL protocol rejected as ambiguous");
const malformed = validateSessionResponse(null);
assert(malformed.ok === false && malformed.ambiguous === true, "Malformed gateway response rejected as ambiguous");
const failedReason = validateSessionResponse({ status: "FAILED", failedreason: "Invalid Store ID" });
assert(failedReason.ok === false && failedReason.reason === "Invalid Store ID" && failedReason.ambiguous === false, "Definitive gateway rejection surfaces failedreason (not ambiguous)");

// Gateway client transport behavior with mocked fetch
const successFetch = async (url, options) => {
  successFetch.calls.push({ url, options });
  return {
    ok: true,
    status: 200,
    json: async () => ({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/pay", store_passwd: "echoed" }),
  };
};
successFetch.calls = [];
const client = createSslcommerzClient({ fetchImpl: successFetch, config: readyConfig });
const response = await client.createSession({ store_id: "s", store_passwd: TEST_PASSWORD, total_amount: "1.00" });
assert(successFetch.calls.length === 1 && successFetch.calls[0].url === SSLCOMMERZ_SESSION_ENDPOINTS.sandbox, "Client posts once to the sandbox endpoint (no retries)");
assert(successFetch.calls[0].options.method === "POST" && successFetch.calls[0].options.headers["Content-Type"] === "application/x-www-form-urlencoded", "Client uses POST with form-urlencoded body");
assert(String(successFetch.calls[0].options.body).includes("store_passwd="), "Credentials are sent to the gateway in the request body");
assert(response.store_passwd === undefined && !JSON.stringify(response).includes(TEST_PASSWORD), "Store password never appears in returned gateway data");

// 15. Timeout handled safely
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
  await timeoutClient.createSession({ store_passwd: TEST_PASSWORD });
} catch (error) {
  timeoutError = error;
}
assert(
  timeoutError instanceof GatewayError && timeoutError.code === "GATEWAY_TIMEOUT" && timeoutError.ambiguous === true,
  "Gateway timeout raises GATEWAY_TIMEOUT marked ambiguous"
);
assert(!String(timeoutError?.message).includes(TEST_PASSWORD), "Timeout error message contains no credentials");

// Network failure
const networkClient = createSslcommerzClient({ fetchImpl: async () => { throw new Error("ECONNREFUSED"); }, config: readyConfig });
let networkError = null;
try {
  await networkClient.createSession({});
} catch (error) {
  networkError = error;
}
assert(networkError?.code === "GATEWAY_NETWORK_ERROR" && networkError?.ambiguous === true, "Network failure marked ambiguous");

// Non-2xx
for (const [status, ambiguous] of [[500, true], [400, false]]) {
  const httpClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: false, status }), config: readyConfig });
  let httpError = null;
  try {
    await httpClient.createSession({});
  } catch (error) {
    httpError = error;
  }
  assert(httpError?.code === "GATEWAY_HTTP_ERROR" && httpError?.ambiguous === ambiguous, `HTTP ${status} handled (ambiguous=${ambiguous})`);
}

// Invalid JSON
const badJsonClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } }), config: readyConfig });
let badJsonError = null;
try {
  await badJsonClient.createSession({});
} catch (error) {
  badJsonError = error;
}
assert(
  badJsonError?.code === "GATEWAY_INVALID_RESPONSE" && badJsonError?.ambiguous === true,
  "Invalid JSON response rejected as ambiguous (request was sent)"
);

// Malformed (non-object) JSON payload
const malformedClient = createSslcommerzClient({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => "not-an-object" }), config: readyConfig });
let malformedError = null;
try {
  await malformedClient.createSession({});
} catch (error) {
  malformedError = error;
}
assert(
  malformedError?.code === "GATEWAY_INVALID_RESPONSE" && malformedError?.ambiguous === true,
  "Malformed gateway payload rejected as ambiguous"
);

// tran_id generation
const tranIds = new Set();
let tranIdValid = true;
for (let i = 0; i < 1000; i++) {
  const id = generateTranId();
  if (!/^[A-Z0-9]+$/.test(id) || id.length > MAX_TRAN_ID_LENGTH) tranIdValid = false;
  tranIds.add(id);
}
assert(tranIdValid, `tran_id format valid and length <= ${MAX_TRAN_ID_LENGTH}`);
assert(tranIds.size === 1000, "1000 generated tran_ids are all unique");

// ============================================================
// B. SERVICE TESTS REQUIRING MONGODB
// ============================================================
section = "B";
console.log("\n=== B. Service tests requiring MongoDB ===");

const uri = process.env.MONGODB_URI?.trim() || "mongodb://127.0.0.1:27017";
let dbAvailable = false;

try {
  await mongoose.connect(uri, { dbName: "pixelmart_payment_session_test", serverSelectionTimeoutMS: 3000 });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_session_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Payment session service tests requiring MongoDB were NOT run.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    await Order.deleteMany({});

    const buyerId = "buyer_session_test";
    const sellerA = "seller_a";

    // Raw insert bypasses the pre-existing order pre-save hook (out of Task 4 scope).
    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      const doc = {
        _id,
        buyer: buyerId,
        items: [
          {
            product: new mongoose.Types.ObjectId(),
            seller: sellerA,
            quantity: 1,
            priceSnap: 10000,
            lineSubtotal: 10000,
          },
        ],
        sellerAllocations: [{ sellerId: sellerA, sellerSubtotal: 10000, allocatedCommission: 1000, sellerNetEarning: 9000 }],
        subtotal: 10000,
        platformCommission: 1000,
        sellerNetEarning: 9000,
        total: 10000,
        paymentStatus: "pending",
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      };
      await Order.collection.insertOne(doc);
      return _id.toString();
    }

    // 3. Missing order
    let e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: new mongoose.Types.ObjectId().toString(), customer: validCustomer }, { config: readyConfig, client: { createSession: async () => ({}) } }),
      { statusCode: 404, code: "ERR_ORDER_NOT_FOUND" }
    );
    assert(e !== null, "Missing order -> 404 ERR_ORDER_NOT_FOUND");

    // 2. Buyer does not own order
    const foreignOrderId = await insertOrder({ buyer: "someone_else" });
    e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: foreignOrderId, customer: validCustomer }, { config: readyConfig, client: { createSession: async () => ({}) } }),
      { statusCode: 403, code: "ERR_ORDER_FORBIDDEN" }
    );
    assert(e !== null, "Buyer cannot initiate payment for another buyer's order -> 403");

    // 4. Cancelled order
    const cancelledOrderId = await insertOrder({ orderStatus: "cancelled" });
    e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: cancelledOrderId, customer: validCustomer }, { config: readyConfig, client: { createSession: async () => ({}) } }),
      { statusCode: 400, code: "ERR_ORDER_CANCELLED" }
    );
    assert(e !== null, "Cancelled order rejected -> 400 ERR_ORDER_CANCELLED");

    // 5. Already completed payment
    const paidOrderId = await insertOrder({ paymentStatus: "completed" });
    e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: paidOrderId, customer: validCustomer }, { config: readyConfig, client: { createSession: async () => ({}) } }),
      { statusCode: 400, code: "ERR_ORDER_NOT_PAYABLE" }
    );
    assert(e !== null, "Already completed payment rejected -> 400 ERR_ORDER_NOT_PAYABLE");

    // 6. Invalid persisted order total
    const badTotalOrderId = await insertOrder({ total: 0 });
    e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: badTotalOrderId, customer: validCustomer }, { config: readyConfig, client: { createSession: async () => ({}) } }),
      { statusCode: 500, code: "ERR_INVALID_ORDER_TOTAL" }
    );
    assert(e !== null, "Invalid persisted order total rejected -> 500 ERR_INVALID_ORDER_TOTAL");

    // 12/17/18. Successful session: safe URL, attempt pending, order unpaid
    const payableOrderId = await insertOrder({ total: 125050 });
    let capturedParams = null;
    const successClient = {
      createSession: async (params) => {
        capturedParams = params;
        return { status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/pay/abc", sessionkey: "SESSION_KEY_ABC" };
      },
    };
    const result = await initiatePaymentSession(
      { buyerId, orderId: payableOrderId, customer: validCustomer, amount: 999999 },
      { config: readyConfig, client: successClient }
    );
    assert(
      typeof result.gatewayPageURL === "string" && result.gatewayPageURL.startsWith("https://sandbox.sslcommerz.com/"),
      "Successful gateway response returns the safe hosted checkout URL"
    );
    assert(/^[A-Z0-9]+$/.test(result.tranId) && result.paymentId.length > 0, "Result includes internal payment reference and tran_id");
    assert(capturedParams.total_amount === "1250.50", "Gateway request uses persisted order amount, ignoring caller-supplied amount");

    const attemptDoc = await Payment.findById(result.paymentId).lean();
    assert(attemptDoc.paymentStatus === "pending" && attemptDoc.gateway_status === "pending", "Payment attempt remains pending after session creation");
    assert(attemptDoc.sslcommerz_session_key === "SESSION_KEY_ABC", "Returned sessionkey persisted on the attempt");
    const orderAfter = await Order.findById(payableOrderId).lean();
    assert(orderAfter.paymentStatus === "pending", "Order remains unpaid after session creation");

    // 20. Concurrent/duplicate initiation controlled
    e = await expectError(
      () => initiatePaymentSession({ buyerId, orderId: payableOrderId, customer: validCustomer }, { config: readyConfig, client: successClient }),
      { statusCode: 409, code: "ERR_PAYMENT_IN_PROGRESS" }
    );
    assert(e !== null, "Second initiation while an attempt is pending -> 409 (controlled)");

    // 16. Definitive gateway rejection recorded safely
    const rejectOrderId = await insertOrder({});
    e = await expectError(
      () => initiatePaymentSession(
        { buyerId, orderId: rejectOrderId, customer: validCustomer },
        { config: readyConfig, client: { createSession: async () => ({ status: "FAILED", failedreason: "Invalid Store ID" }) } }
      ),
      { statusCode: 502, code: "ERR_GATEWAY_SESSION_REJECTED" }
    );
    const rejectedAttempt = await Payment.findOne({ order: rejectOrderId }).lean();
    assert(
      e !== null && rejectedAttempt?.paymentStatus === "failed" && rejectedAttempt?.gateway_status === "failed" && rejectedAttempt?.failure_reason === "Invalid Store ID",
      "Definitive gateway rejection recorded as failed with reason"
    );
    assert((await Order.findById(rejectOrderId).lean()).paymentStatus === "pending", "Rejected attempt does not mark the order paid");

    // 15b. Ambiguous timeout recorded distinctly and never treated as proof
    // that no gateway session exists: the attempt stays pending/unknown so a
    // later verified callback or IPN can reconcile it by tran_id.
    const timeoutOrderId = await insertOrder({});
    e = await expectError(
      () => initiatePaymentSession(
        { buyerId, orderId: timeoutOrderId, customer: validCustomer },
        { config: readyConfig, client: { createSession: async () => { throw new GatewayError("GATEWAY_TIMEOUT", "timeout", { ambiguous: true }); } } }
      ),
      { statusCode: 502, code: "ERR_GATEWAY_AMBIGUOUS" }
    );
    const timeoutAttempt = await Payment.findOne({ order: timeoutOrderId }).lean();
    assert(
      e !== null &&
        timeoutAttempt?.failure_reason === "ambiguous_gateway_timeout_or_network_error" &&
        timeoutAttempt?.paymentStatus === "pending" &&
        timeoutAttempt?.gateway_status === "pending",
      "Ambiguous timeout keeps the attempt pending/unknown (never treated as proof no session exists)"
    );
    assert((await Order.findById(timeoutOrderId).lean()).paymentStatus === "pending", "Ambiguous outcome does not mark the order paid");

    // 19b. Store password never in service output or error messages
    const allOutput = JSON.stringify({ result, messages: [e?.message, configError?.message] });
    assert(!allOutput.includes(TEST_PASSWORD), "Store password never appears in service output or error messages");

    // Retry after a DEFINITIVE failure is allowed and uses a new tran_id.
    const rejectedTranId = rejectedAttempt.sslcommerz_tran_id;
    const retryResult = await initiatePaymentSession(
      { buyerId, orderId: rejectOrderId, customer: validCustomer },
      { config: readyConfig, client: successClient }
    );
    assert(retryResult.tranId !== rejectedTranId, "Retry after definitive failure uses a new tran_id (never reused)");
    assert((await Payment.countDocuments({ order: rejectOrderId })) === 2, "Multiple payment attempts for one order are preserved");

    await Payment.deleteMany({});
    await Order.deleteMany({});
  } finally {
    // Restricted MongoDB deployments (e.g. Atlas shared tiers) may not allow
    // dropDatabase; deleting the test documents is sufficient and safe.
    await Payment.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

// ============================================================
// SUMMARY
// ============================================================
console.log("\n===================================");
console.log("Payment session/gateway test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; service tests requiring the database were not run.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
