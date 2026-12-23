// SSLCOMMERZ callback & IPN handler tests for PixelMart Phase 6 Task 7.
// Run with: node test-payment-callbacks.mjs
//
// Gateway HTTP is mocked by replacing globalThis.fetch (the gateway client
// resolves fetch at call time). Database-backed tests use a real MongoDB and
// are SKIPPED when unavailable. Safe cleanup - never dropDatabase().

// Test configuration MUST be set before the modules that read env.js load.
process.env.SSLCOMMERZ_STORE_ID = "test_store_id";
process.env.SSLCOMMERZ_STORE_PASSWORD = "test_store_password";
process.env.SSLCOMMERZ_IS_SANDBOX = "true";
// Force JSON responses (no frontend redirect) and prove redirects are config-driven.
process.env.CLIENT_PAYMENT_SUCCESS_URL = "";
process.env.CLIENT_PAYMENT_FAILURE_URL = "";
process.env.CLIENT_PAYMENT_CANCEL_URL = "";

import mongoose from "mongoose";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";

// Dynamic imports: env.js loads only after the test configuration above.
const { env } = await import("./src/config/env.js");
const {
  handleSuccessCallback,
  handleFailureCallback,
  handleCancelCallback,
  handleIpn,
} = await import("./src/controllers/paymentCallback.controller.js");
const { paymentCallbackRouter } = await import("./src/routes/paymentCallback.routes.js");

let passed = 0;
let failed = 0;
const failures = [];
let section = "A";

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

function mockReq({ body = {}, query = {} } = {}) {
  return { body, query, headers: {}, params: {} };
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    redirectedTo: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
    redirect(code, url) {
      res.statusCode = code;
      res.redirectedTo = url;
      return res;
    },
  };
  return res;
}

const realFetch = globalThis.fetch;
const TEST_PASSWORD = "test_store_password";
const VAL_ID = "VAL_CB_1";

function mockValidationFetch(payment, overrides = {}) {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status: "VALID",
      tran_id: payment.sslcommerz_tran_id,
      val_id: VAL_ID,
      amount: "1250.50",
      currency: "BDT",
      ...overrides,
    }),
  });
}

function restoreFetch() {
  globalThis.fetch = realFetch;
}

// ============================================================
// A. TESTS WITHOUT DATABASE
// ============================================================
console.log("=== A. Callback tests without database ===");

// Missing val_id
assert(
  (await expectAsyncError(() => handleSuccessCallback(mockReq({}), mockRes()), { statusCode: 400, code: "ERR_INVALID_VAL_ID" })) !== null,
  "Success callback without val_id rejected with 400"
);
assert(
  (await expectAsyncError(() => handleIpn(mockReq({}), mockRes()), { statusCode: 400, code: "ERR_INVALID_IPN" })) !== null,
  "IPN without val_id rejected with 400"
);

// Failure/cancel callbacks are no-ops (no database access needed)
const failureRes = mockRes();
await handleFailureCallback(mockReq({ body: { tran_id: "X", status: "FAILED" } }), failureRes);
assert(failureRes.statusCode === 200 && failureRes.body?.success === true, "Failure callback returns a safe response without mutating anything");

const cancelRes = mockRes();
await handleCancelCallback(mockReq({ body: { tran_id: "X" } }), cancelRes);
assert(cancelRes.statusCode === 200 && cancelRes.body?.success === true, "Cancel callback returns a safe response without mutating anything");

// Route structure: 4 route groups, no auth/role middleware on the public router
const stack = paymentCallbackRouter.stack;
const routePaths = stack.filter((l) => l.route).map((l) => ({ path: l.route.path, methods: Object.keys(l.route.methods) }));
const hasRoute = (path, method) => routePaths.some((r) => r.path === path && r.methods.includes(method));
assert(
  hasRoute("/success", "get") && hasRoute("/success", "post") &&
    hasRoute("/failure", "get") && hasRoute("/failure", "post") &&
    hasRoute("/cancel", "get") && hasRoute("/cancel", "post") &&
    hasRoute("/ipn", "post"),
  "Callback router exposes success/failure/cancel (GET+POST) and IPN (POST)"
);
assert(stack.filter((l) => !l.route).length === 1, "Callback router has only the body-parser layer - no auth/role guards");

// ============================================================
// B. TESTS AGAINST REAL MONGODB
// ============================================================
section = "B";
console.log("\n=== B. Callback tests against MongoDB ===");

let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_payment_callbacks_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_callbacks_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed callback/IPN tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    await Order.deleteMany({});

    const BUYER = "buyer_callback_test";

    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer: BUYER,
        items: [{ product: new mongoose.Types.ObjectId(), seller: "seller_c", quantity: 1, priceSnap: 125050, lineSubtotal: 125050 }],
        sellerAllocations: [{ sellerId: "seller_c", sellerSubtotal: 125050, allocatedCommission: 12505, sellerNetEarning: 112545 }],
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

    let counter = 0;
    async function insertPayment(orderId, overrides = {}) {
      counter += 1;
      return Payment.create({
        order: orderId,
        buyer: BUYER,
        amount: 125050,
        currency: "BDT",
        paymentStatus: "pending",
        gateway: "sslcommerz",
        gateway_status: "pending",
        sslcommerz_tran_id: `PMCB${String(counter).padStart(4, "0")}`,
        ...overrides,
      });
    }

    // --- Success callback ---

    // Valid val_id + verified transaction
    const orderId = await insertOrder({});
    const payment = await insertPayment(orderId);
    mockValidationFetch(payment);
    const res = mockRes();
    await handleSuccessCallback(mockReq({ body: { val_id: VAL_ID, amount: "0.01", buyer: "spoofed" } }), res);
    const paymentAfter = await Payment.findById(payment._id).lean();
    const orderAfter = await Order.findById(orderId).lean();
    assert(res.statusCode === 200 && res.body?.data?.finalized === true, "Valid success callback finalizes the payment");
    assert(paymentAfter.paymentStatus === "completed" && orderAfter.paymentStatus === "completed", "Success callback completes Payment and pays Order");
    assert(orderAfter.orderStatus === "pending", "Success callback leaves orderStatus unchanged");
    assert(!JSON.stringify(res.body).includes(TEST_PASSWORD), "Success response contains no gateway credentials");

    // Repeated success callback
    const resRepeat = mockRes();
    await handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), resRepeat);
    assert(resRepeat.body?.data?.alreadyCompleted === true, "Repeated success callback is idempotent");

    // Spoofed buyer/order/amount in payload are ignored (resolved from records)
    const orderSpoofId = await insertOrder({});
    const paymentSpoof = await insertPayment(orderSpoofId);
    mockValidationFetch(paymentSpoof);
    const resSpoof = mockRes();
    await handleSuccessCallback(
      mockReq({ body: { val_id: VAL_ID, buyer_id: "attacker", order_id: new mongoose.Types.ObjectId().toString(), amount: "1.00", currency: "USD", status: "VALID" } }),
      resSpoof
    );
    assert(
      resSpoof.body?.data?.order?.id === orderSpoofId.toString() &&
        (await Payment.findById(paymentSpoof._id).lean()).amount === 125050 &&
        (await Order.findById(orderSpoofId).lean()).total === 125050,
      "Spoofed buyer/order/amount/currency in callback are ignored"
    );

    // Missing val_id -> already covered in section A.
    // Invalid transaction
    const orderInvalidId = await insertOrder({});
    const paymentInvalid = await insertPayment(orderInvalidId);
    mockValidationFetch(paymentInvalid, { status: "INVALID_TRANSACTION" });
    assert(
      (await expectAsyncError(() => handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_TRANSACTION_INVALID" })) !== null &&
        (await Payment.findById(paymentInvalid._id).lean()).paymentStatus === "pending",
      "Invalid transaction callback does not complete the payment"
    );

    // Wrong amount
    const orderAmountId = await insertOrder({});
    const paymentAmount = await insertPayment(orderAmountId);
    mockValidationFetch(paymentAmount, { amount: "999.99" });
    assert(
      (await expectAsyncError(() => handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_AMOUNT_MISMATCH" })) !== null &&
        (await Payment.findById(paymentAmount._id).lean()).paymentStatus === "pending",
      "Wrong amount callback rejected without completing the payment"
    );

    // Wrong currency
    const orderCurId = await insertOrder({});
    const paymentCur = await insertPayment(orderCurId);
    mockValidationFetch(paymentCur, { currency: "USD" });
    assert(
      (await expectAsyncError(() => handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_CURRENCY_MISMATCH" })) !== null,
      "Wrong currency callback rejected"
    );

    // Unknown Payment
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ status: "VALID", tran_id: "UNKNOWN_CB_TXN", val_id: VAL_ID, amount: "1.00", currency: "BDT" }) });
    assert(
      (await expectAsyncError(() => handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { statusCode: 404, code: "ERR_PAYMENT_NOT_FOUND" })) !== null,
      "Unknown transaction callback rejected with 404"
    );

    // Validation service unavailable
    const orderOutageId = await insertOrder({});
    const paymentOutage = await insertPayment(orderOutageId);
    globalThis.fetch = async () => {
      throw new Error("network down");
    };
    assert(
      (await expectAsyncError(() => handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { statusCode: 503, code: "ERR_VALIDATION_UNAVAILABLE" })) !== null &&
        (await Payment.findById(paymentOutage._id).lean()).paymentStatus === "pending",
      "Validation outage returns 503 and never marks the payment failed"
    );

    // --- Failure and cancel callbacks ---

    // Forged failure/cancel after a successful payment: nothing changes.
    const paidOrderBefore = await Order.findById(orderId).lean();
    const paidPaymentBefore = await Payment.findById(payment._id).lean();
    const failureAfterSuccess = mockRes();
    await handleFailureCallback(mockReq({ body: { tran_id: payment.sslcommerz_tran_id, status: "FAILED", val_id: VAL_ID } }), failureAfterSuccess);
    const cancelAfterSuccess = mockRes();
    await handleCancelCallback(mockReq({ body: { tran_id: payment.sslcommerz_tran_id } }), cancelAfterSuccess);
    const paidOrderAfter = await Order.findById(orderId).lean();
    const paidPaymentAfter = await Payment.findById(payment._id).lean();
    assert(
      paidOrderAfter.paymentStatus === paidOrderBefore.paymentStatus &&
        paidOrderAfter.orderStatus === paidOrderBefore.orderStatus &&
        paidPaymentAfter.paymentStatus === paidPaymentBefore.paymentStatus &&
        paidOrderAfter.total === paidOrderBefore.total,
      "Forged failure/cancel callbacks after a successful payment change nothing"
    );

    // Forged failure/cancel for a pending payment: state preserved (no trusted evidence).
    const forgedOrderId = await insertOrder({});
    const forgedPayment = await insertPayment(forgedOrderId);
    await handleFailureCallback(mockReq({ body: { tran_id: forgedPayment.sslcommerz_tran_id, status: "FAILED" } }), mockRes());
    await handleCancelCallback(mockReq({ body: { tran_id: forgedPayment.sslcommerz_tran_id } }), mockRes());
    const forgedPaymentAfter = await Payment.findById(forgedPayment._id).lean();
    assert(
      forgedPaymentAfter.paymentStatus === "pending" && forgedPaymentAfter.gateway_status === "pending",
      "Forged failure/cancel callbacks preserve the pending/unknown state"
    );

    // --- IPN ---

    // Valid IPN
    const ipnOrderId = await insertOrder({});
    const ipnPayment = await insertPayment(ipnOrderId);
    mockValidationFetch(ipnPayment);
    const ipnRes = mockRes();
    await handleIpn(mockReq({ body: { val_id: VAL_ID, tran_id: ipnPayment.sslcommerz_tran_id, amount: "999999", status: "VALID" } }), ipnRes);
    assert(ipnRes.statusCode === 200 && ipnRes.body?.data?.finalized === true, "Valid IPN finalizes the payment via the same path");
    assert((await Order.findById(ipnOrderId).lean()).paymentStatus === "completed", "Valid IPN pays the order");
    assert(!JSON.stringify(ipnRes.body).includes(TEST_PASSWORD), "IPN response contains no gateway credentials");

    // Repeated IPN
    const ipnRepeatRes = mockRes();
    await handleIpn(mockReq({ body: { val_id: VAL_ID } }), ipnRepeatRes);
    assert(ipnRepeatRes.body?.data?.alreadyCompleted === true, "Repeated IPN is idempotent");

    // Invalid IPN
    const ipnInvalidOrderId = await insertOrder({});
    const ipnInvalidPayment = await insertPayment(ipnInvalidOrderId);
    mockValidationFetch(ipnInvalidPayment, { status: "INVALID_TRANSACTION" });
    assert(
      (await expectAsyncError(() => handleIpn(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_TRANSACTION_INVALID" })) !== null &&
        (await Payment.findById(ipnInvalidPayment._id).lean()).paymentStatus === "pending",
      "Invalid IPN never completes the order"
    );

    // IPN amount mismatch
    const ipnAmountOrderId = await insertOrder({});
    const ipnAmountPayment = await insertPayment(ipnAmountOrderId);
    mockValidationFetch(ipnAmountPayment, { amount: "100.00" });
    assert(
      (await expectAsyncError(() => handleIpn(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_AMOUNT_MISMATCH" })) !== null,
      "IPN amount mismatch rejected"
    );

    // IPN currency mismatch
    const ipnCurOrderId = await insertOrder({});
    const ipnCurPayment = await insertPayment(ipnCurOrderId);
    mockValidationFetch(ipnCurPayment, { currency: "USD" });
    assert(
      (await expectAsyncError(() => handleIpn(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { code: "ERR_CURRENCY_MISMATCH" })) !== null,
      "IPN currency mismatch rejected"
    );

    // Unknown transaction IPN
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ status: "VALID", tran_id: "UNKNOWN_IPN", val_id: VAL_ID, amount: "1.00", currency: "BDT" }) });
    assert(
      (await expectAsyncError(() => handleIpn(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { statusCode: 404 })) !== null,
      "Unknown transaction IPN rejected"
    );

    // IPN outage
    const ipnOutageOrderId = await insertOrder({});
    const ipnOutagePayment = await insertPayment(ipnOutageOrderId);
    globalThis.fetch = async () => {
      throw new Error("network down");
    };
    assert(
      (await expectAsyncError(() => handleIpn(mockReq({ body: { val_id: VAL_ID } }), mockRes()), { statusCode: 503, code: "ERR_VALIDATION_UNAVAILABLE" })) !== null &&
        (await Payment.findById(ipnOutagePayment._id).lean()).paymentStatus === "pending",
      "IPN validation outage returns 503 (gateway can retry) and preserves state"
    );

    // IPN and success callback arriving concurrently for the same payment.
    const concurrentOrderId = await insertOrder({});
    const concurrentPayment = await insertPayment(concurrentOrderId);
    mockValidationFetch(concurrentPayment);
    const ipnConcurrentRes = mockRes();
    const successConcurrentRes = mockRes();
    const [ipnConcurrent, successConcurrent] = await Promise.allSettled([
      handleIpn(mockReq({ body: { val_id: VAL_ID } }), ipnConcurrentRes),
      handleSuccessCallback(mockReq({ body: { val_id: VAL_ID } }), successConcurrentRes),
    ]);
    const concurrentFinalizedCount = [ipnConcurrentRes, successConcurrentRes].filter(
      (res) => res.body?.data?.finalized === true
    ).length;
    const concurrentPaymentAfter = await Payment.findById(concurrentPayment._id).lean();
    const concurrentOrderAfter = await Order.findById(concurrentOrderId).lean();
    const concurrentFailCodes = [ipnConcurrent, successConcurrent]
      .filter((r) => r.status === "rejected")
      .map((r) => r.reason?.code);
    assert(
      concurrentPaymentAfter.paymentStatus === "completed" && concurrentOrderAfter.paymentStatus === "completed",
      "Concurrent IPN + success callback leave a consistent completed state"
    );
    assert(
      concurrentFinalizedCount === 1,
      "Concurrent IPN + success apply the finalization effect exactly once"
    );
    assert(
      concurrentFailCodes.every((code) => code === "ERR_PAYMENT_CONFLICT"),
      "Concurrent IPN + success callback never produce silent double effects"
    );
    console.log(
      "  (concurrent outcomes:",
      [
        ipnConcurrent.status === "rejected" ? `ipn rejected:${ipnConcurrent.reason?.code}` : `ipn ${ipnConcurrentRes.body?.data?.finalized ? "finalized" : "alreadyCompleted"}`,
        successConcurrent.status === "rejected" ? `success rejected:${successConcurrent.reason?.code}` : `success ${successConcurrentRes.body?.data?.finalized ? "finalized" : "alreadyCompleted"}`,
      ].join(", ") + ")"
    );

    restoreFetch();
    await Payment.deleteMany({});
    await Order.deleteMany({});
  } finally {
    restoreFetch();
    await Payment.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Payment callback/IPN test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; database-backed tests were not run.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
