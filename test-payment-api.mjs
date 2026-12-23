// Payment initiation API tests for PixelMart Phase 6 Task 5.
// Run with: node test-payment-api.mjs
//
// Section A: controller/route assertions - no database required.
// Section B: controller tests against a real MongoDB (persistence, ownership,
//            concurrency) - SKIPPED when MongoDB is unavailable.
//
// The SSLCOMMERZ HTTP call is mocked by replacing globalThis.fetch (the
// gateway client resolves fetch at call time). No real gateway is contacted
// and no real credentials are used.

// Test configuration MUST be set before the modules that read env.js load.
process.env.SSLCOMMERZ_STORE_ID = "test_store_id";
process.env.SSLCOMMERZ_STORE_PASSWORD = "test_store_password";
process.env.SSLCOMMERZ_IS_SANDBOX = "true";

import mongoose from "mongoose";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";
import { requireAuth, requireRole, requireNotBlocked } from "./src/middleware/auth.mjs";

// Dynamic imports: env.js is loaded only after the test configuration above.
const { initiateBuyerPayment } = await import("./src/controllers/payment.controller.js");
const { buyerPaymentRouter } = await import("./src/routes/payment.routes.js");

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

function mockReq({ user, body } = {}) {
  return { user, body };
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

const TEST_PASSWORD = "test_store_password";
const BUYER_ID = "buyer_payment_api_test";const validCustomer = {
  name: "API Test Buyer",
  email: "api-test@example.com",
  phone: "01700000000",
  address1: "1 API Street",
  city: "Dhaka",
};

const realFetch = globalThis.fetch;
function setFetch(fn) {
  globalThis.fetch = fn;
}
function restoreFetch() {
  globalThis.fetch = realFetch;
}

const successGateway = async () => ({
  ok: true,
  status: 200,
  json: async () => ({
    status: "SUCCESS",
    GatewayPageURL: "https://sandbox.sslcommerz.com/pay/api-test",
    sessionkey: "SK_API_TEST",
  }),
});

// ============================================================
// A. CONTROLLER / ROUTE TESTS (no database)
// ============================================================
let section = "A";
console.log("=== A. Controller and route tests (no database) ===");

// 1. Unauthenticated: no verified user on the request.
let e = await expectError(
  () => initiateBuyerPayment(mockReq({ body: { orderId: "a".repeat(24), customer: validCustomer } }), mockRes()),
  { statusCode: 401, code: "ERR_UNAUTHENTICATED" }
);
assert(e !== null, "Unauthenticated request rejected with 401");

// 4. Missing orderId
e = await expectError(
  () => initiateBuyerPayment(mockReq({ user: { id: BUYER_ID }, body: { customer: validCustomer } }), mockRes()),
  { statusCode: 400, code: "ERR_VALIDATION" }
);
assert(e !== null, "Missing orderId rejected with 400");

// 5. Invalid orderId
e = await expectError(
  () => initiateBuyerPayment(mockReq({ user: { id: BUYER_ID }, body: { orderId: "not-an-object-id", customer: validCustomer } }), mockRes()),
  { statusCode: 400, code: "ERR_VALIDATION" }
);
assert(e !== null, "Invalid orderId rejected with 400");

// 13-15. Client-supplied amount / buyer ID / transaction ID rejected (strict schema)
for (const spoofed of [{ amount: 1 }, { buyerId: "someone_else" }, { transactionId: "FAKE_TXN" }]) {
  e = await expectError(
    () => initiateBuyerPayment(
      mockReq({ user: { id: BUYER_ID }, body: { orderId: "a".repeat(24), customer: validCustomer, ...spoofed } }),
      mockRes()
    ),
    { statusCode: 400, code: "ERR_VALIDATION" }
  );
  assert(e !== null, `Client-supplied ${Object.keys(spoofed)[0]} rejected (strict validation)`);
}

// Route structure: guards and the POST /initiate route.
const stack = buyerPaymentRouter.stack;
const routeLayer = stack.find((layer) => layer.route && layer.route.path === "/initiate");
const guardLayers = stack.filter((layer) => !layer.route);
assert(routeLayer !== undefined && routeLayer.route.methods.post === true, "POST /initiate route is registered");
assert(guardLayers.length === 3, "Router declares exactly 3 guards (requireAuth, requireRole('buyer'), requireNotBlocked)");
assert(stack[stack.length - 1] === routeLayer, "Route runs after all guards");

// Router is mounted under /api/buyer/payments in app.js.
// (Express 5 router layers do not expose mount paths, and executing the auth
// guards requires the live Better Auth context; the live HTTP check is done in
// the runtime verification step instead.)
const { readFileSync } = await import("node:fs");
const appSource = readFileSync("./src/app.js", "utf8");
assert(
  appSource.includes('app.use("/api/buyer/payments", buyerPaymentRouter)'),
  "Payment router is mounted at /api/buyer/payments in app.js"
);

// Auth guard execution with a mocked Better Auth API:
// 1. unauthenticated -> 401, 2. seller -> 403, 3. admin -> 403, buyer -> allowed.
function fakeAuthProvider(user) {
  return { api: { getSession: async () => (user ? { user } : null) } };
}

function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error ?? null));
  });
}

const authReq = (user) => ({
  headers: {},
  app: { locals: { betterAuth: fakeAuthProvider(user) } },
});

const noSessionError = await runMiddleware(requireAuth(), authReq(null));
assert(noSessionError?.statusCode === 401, "Unauthenticated request rejected by requireAuth with 401");

for (const role of ["seller", "admin"]) {
  const roleError = await runMiddleware(requireRole("buyer"), authReq({ id: "u_1", role }));
  assert(roleError?.statusCode === 403, `${role} rejected from buyer-only route with 403`);
}

const buyerReq = authReq({ id: "u_buyer", role: "buyer" });
const buyerError = await runMiddleware(requireRole("buyer"), buyerReq);
assert(buyerError === null && buyerReq.user?.id === "u_buyer", "Buyer passes the buyer-only guard");

const blockedReq = authReq({ id: "u_blocked", role: "buyer", isBlocked: true });
const blockedError = await runMiddleware(requireNotBlocked(), blockedReq);
assert(blockedError?.statusCode === 403, "Blocked buyer rejected with 403");

// ============================================================
// B. TESTS AGAINST REAL MONGODB
// ============================================================
section = "B";
console.log("\n=== B. Controller tests against MongoDB ===");

const uri = process.env.MONGODB_URI?.trim() || "mongodb://127.0.0.1:27017";
let dbAvailable = false;

try {
  await mongoose.connect(uri, { dbName: "pixelmart_payment_api_test", serverSelectionTimeoutMS: 3000 });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_api_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Persistence, ownership and concurrency tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    await Order.deleteMany({});

    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer: BUYER_ID,
        items: [
          {
            product: new mongoose.Types.ObjectId(),
            seller: "seller_api_test",
            quantity: 1,
            priceSnap: 10000,
            lineSubtotal: 10000,
          },
        ],
        sellerAllocations: [
          { sellerId: "seller_api_test", sellerSubtotal: 10000, allocatedCommission: 1000, sellerNetEarning: 9000 },
        ],
        subtotal: 10000,
        platformCommission: 1000,
        sellerNetEarning: 9000,
        total: 125050,
        paymentStatus: "pending",
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id.toString();
    }

    const callInitiate = (orderId, extra = {}) =>
      initiateBuyerPayment(
        mockReq({ user: { id: BUYER_ID, role: "buyer" }, body: { orderId, customer: validCustomer, ...extra } }),
        mockRes()
      );

    // 6. Another buyer's order -> 403
    const foreignOrderId = await insertOrder({ buyer: "another_buyer" });
    e = await expectError(() => callInitiate(foreignOrderId), { statusCode: 403, code: "ERR_ORDER_FORBIDDEN" });
    assert(e !== null, "Buyer cannot initiate payment for another buyer's order (403)");

    // 7. Nonexistent order -> 404
    e = await expectError(() => callInitiate(new mongoose.Types.ObjectId().toString()), { statusCode: 404, code: "ERR_ORDER_NOT_FOUND" });
    assert(e !== null, "Nonexistent order returns 404");

    // 8. Cancelled order -> 400
    const cancelledOrderId = await insertOrder({ orderStatus: "cancelled" });
    e = await expectError(() => callInitiate(cancelledOrderId), { statusCode: 400, code: "ERR_ORDER_CANCELLED" });
    assert(e !== null, "Cancelled order rejected with 400");

    // 9. Already completed order -> 400
    const paidOrderId = await insertOrder({ paymentStatus: "completed" });
    e = await expectError(() => callInitiate(paidOrderId), { statusCode: 400, code: "ERR_ORDER_NOT_PAYABLE" });
    assert(e !== null, "Already completed order rejected with 400");

    // 10/11/18/19. Valid initiation
    const orderId = await insertOrder({});
    setFetch(successGateway);
    const res = mockRes();
    await initiateBuyerPayment(
      mockReq({ user: { id: BUYER_ID, role: "buyer" }, body: { orderId, customer: validCustomer } }),
      res
    );
    assert(res.statusCode === 201 && res.body?.success === true, "Valid buyer initiation returns 201 success");
    const paymentUrl = res.body?.data?.payment?.gatewayPageURL;
    assert(
      typeof paymentUrl === "string" && paymentUrl.startsWith("https://sandbox.sslcommerz.com/"),
      "Response includes the hosted gateway URL"
    );
    assert(!JSON.stringify(res.body).includes(TEST_PASSWORD), "Response does not include the Store Password");

    const attempt = await Payment.findById(res.body.data.payment.paymentId).lean();
    assert(attempt?.paymentStatus === "pending" && attempt?.gateway_status === "pending", "Payment remains pending after successful initiation");
    assert(attempt?.buyer === BUYER_ID, "Payment buyer comes from the verified session (not the body)");
    assert((await Order.findById(orderId).lean()).paymentStatus === "pending", "Order remains unpaid after successful initiation");

    // 20. Concurrency protection
    e = await expectError(() => callInitiate(orderId), { statusCode: 409, code: "ERR_PAYMENT_IN_PROGRESS" });
    assert(e !== null, "Second initiation while an attempt is pending returns 409");

    // 16. Definitive gateway failure
    const rejectOrderId = await insertOrder({});
    setFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ status: "FAILED", failedreason: "Invalid Store" }),
    }));
    e = await expectError(() => callInitiate(rejectOrderId), { statusCode: 502, code: "ERR_GATEWAY_SESSION_REJECTED" });
    const rejectedAttempt = await Payment.findOne({ order: rejectOrderId }).lean();
    assert(
      e !== null && rejectedAttempt?.paymentStatus === "failed" && rejectedAttempt?.failure_reason === "Invalid Store",
      "Definitive gateway failure returns 502 and records the failure state"
    );

    // 17. Ambiguous gateway failure is not reported as a definitive payment failure
    const ambiguousOrderId = await insertOrder({});
    setFetch(async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    });
    const ambiguousError = await expectError(
      () => callInitiate(ambiguousOrderId),
      { statusCode: 502, code: "ERR_GATEWAY_AMBIGUOUS" }
    );
    const ambiguousAttempt = await Payment.findOne({ order: ambiguousOrderId }).lean();
    assert(
      ambiguousError !== null &&
        ambiguousAttempt?.paymentStatus === "pending" &&
        ambiguousAttempt?.failure_reason === "ambiguous_gateway_timeout_or_network_error",
      "Ambiguous gateway outcome keeps the attempt pending/unknown (not a definitive failure)"
    );

    // Legitimate retry after a definitive failure: new tran_id, attempts preserved
    setFetch(successGateway);
    const retryRes = mockRes();
    await initiateBuyerPayment(
      mockReq({ user: { id: BUYER_ID, role: "buyer" }, body: { orderId: rejectOrderId, customer: validCustomer } }),
      retryRes
    );
    assert(
      retryRes.statusCode === 201 && retryRes.body.data.payment.tranId !== rejectedAttempt.sslcommerz_tran_id,
      "Retry after definitive failure succeeds with a new tran_id"
    );
    assert((await Payment.countDocuments({ order: rejectOrderId })) === 2, "Multiple payment attempts for one order are preserved");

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

// ============================================================
// SUMMARY
// ============================================================
console.log("\n===================================");
console.log("Payment initiation API test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; persistence/ownership/concurrency tests were not run.");
}
console.log("Note: HTTP-level 401/403 role enforcement is provided by the already-tested");
console.log("requireAuth/requireRole middleware; this suite verifies controller behavior,");
console.log("route structure and mounting (no live Better Auth session in tests).");
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
