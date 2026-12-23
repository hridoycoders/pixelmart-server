// Payment finalization tests for PixelMart Phase 6 Task 7.
// Run with: node test-payment-finalization.mjs
//
// Section A: trusted-input validation - no database required.
// Section B: finalization against a real MongoDB - SKIPPED when unavailable.
// Uses safe cleanup (deleteMany) - never dropDatabase().

import mongoose from "mongoose";
import { env } from "./src/config/env.js";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";
import { finalizeVerifiedPayment } from "./src/services/payment-finalization.service.js";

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

// ============================================================
// A. TRUSTED-INPUT VALIDATION (no database)
// ============================================================
console.log("=== A. Trusted-input validation (no database) ===");

assert(
  (await expectAsyncError(() => finalizeVerifiedPayment(null), { statusCode: 400, code: "ERR_UNVERIFIED_PAYMENT" })) !== null,
  "Null result rejected"
);
assert(
  (await expectAsyncError(() => finalizeVerifiedPayment({ verified: false }), { statusCode: 400, code: "ERR_UNVERIFIED_PAYMENT" })) !== null,
  "Unverified result rejected"
);
assert(
  (await expectAsyncError(
    () => finalizeVerifiedPayment({ verified: true, payment: { id: "x" }, order: { id: "y" }, gateway: {} }),
    { statusCode: 400, code: "ERR_UNVERIFIED_PAYMENT" }
  )) !== null,
  "Malformed verified result rejected (invalid IDs / gateway fields)"
);
assert(
  (await expectAsyncError(
    () => finalizeVerifiedPayment({
      verified: true,
      payment: { id: new mongoose.Types.ObjectId().toString() },
      order: { id: new mongoose.Types.ObjectId().toString() },
      gateway: { status: "VALID", valId: "V1", tranId: "T1", amount: 100, currency: "USD" },
    }),
    { statusCode: 400, code: "ERR_UNVERIFIED_PAYMENT" }
  )) !== null,
  "Non-BDT verified result rejected"
);

// ============================================================
// B. FINALIZATION AGAINST REAL MONGODB
// ============================================================
section = "B";
console.log("\n=== B. Finalization tests against MongoDB ===");

let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_payment_finalization_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_payment_finalization_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed finalization tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Payment.deleteMany({});
    await Order.deleteMany({});

    const BUYER = "buyer_finalization_test";

    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer: BUYER,
        items: [{ product: new mongoose.Types.ObjectId(), seller: "seller_f", quantity: 1, priceSnap: 125050, lineSubtotal: 125050 }],
        sellerAllocations: [{ sellerId: "seller_f", sellerSubtotal: 125050, allocatedCommission: 12505, sellerNetEarning: 112545 }],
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
        sslcommerz_tran_id: `PMFINAL${String(counter).padStart(4, "0")}`,
        ...overrides,
      });
    }

    function verifiedFor(payment, order, overrides = {}) {
      return {
        verified: true,
        alreadyCompleted: false,
        payment: {
          id: payment._id.toString(),
          tranId: payment.sslcommerz_tran_id,
          amount: payment.amount,
          currency: payment.currency,
          paymentStatus: payment.paymentStatus,
          gatewayStatus: payment.gateway_status,
        },
        order: {
          id: order._id.toString(),
          buyer: order.buyer,
          total: order.total,
          paymentStatus: order.paymentStatus,
          orderStatus: order.orderStatus,
        },
        gateway: {
          status: "VALID",
          valId: "VAL_FIN_1",
          tranId: payment.sslcommerz_tran_id,
          amount: payment.amount,
          currency: payment.currency,
        },
        ...overrides,
      };
    }

    // 1. Verified payment completes; order paid; orderStatus and financial
    //    snapshots unchanged.
    const order1Id = await insertOrder({});
    const payment1 = await insertPayment(order1Id);
    const orderBefore = await Order.findById(order1Id).lean();

    const result1 = await finalizeVerifiedPayment(verifiedFor(payment1, orderBefore));
    const payment1After = await Payment.findById(payment1._id).lean();
    const order1After = await Order.findById(order1Id).lean();

    assert(result1.finalized === true, "Verified payment finalizes successfully");
    assert(
      payment1After.paymentStatus === "completed" && payment1After.gateway_status === "completed",
      "Payment and gateway statuses become completed"
    );
    assert(
      payment1After.gateway_response_reference === "VAL_FIN_1" && payment1After.verified_at instanceof Date,
      "Verified gateway reference and timestamp are persisted"
    );
    assert(order1After.paymentStatus === "completed", "Corresponding Order becomes paid");
    assert(order1After.orderStatus === "pending", "Order orderStatus remains unchanged");
    assert(
      JSON.stringify(order1After.sellerAllocations) === JSON.stringify(orderBefore.sellerAllocations) &&
        JSON.stringify(order1After.items) === JSON.stringify(orderBefore.items) &&
        order1After.subtotal === orderBefore.subtotal &&
        order1After.platformCommission === orderBefore.platformCommission &&
        order1After.total === orderBefore.total,
      "Commission, allocations, snapshots and totals remain unchanged"
    );

    // 2. Repeated finalization is idempotent.
    const payment1BeforeRepeat = await Payment.findById(payment1._id).lean();
    const result1b = await finalizeVerifiedPayment(verifiedFor(payment1, order1After));
    const payment1AfterRepeat = await Payment.findById(payment1._id).lean();
    assert(result1b.alreadyCompleted === true && result1b.finalized === false, "Repeated finalization reports idempotent success");
    assert(
      String(payment1AfterRepeat.updatedAt) === String(payment1BeforeRepeat.updatedAt),
      "Repeated finalization performs no writes"
    );

    // 3. Two concurrent finalization attempts for the same Payment.
    const order3Id = await insertOrder({});
    const payment3 = await insertPayment(order3Id);
    const order3 = await Order.findById(order3Id).lean();
    const concurrent = await Promise.allSettled([
      finalizeVerifiedPayment(verifiedFor(payment3, order3)),
      finalizeVerifiedPayment(verifiedFor(payment3, order3)),
    ]);
    const fulfilled = concurrent.filter((r) => r.status === "fulfilled");
    const finalizedCount = fulfilled.filter((r) => r.value.finalized === true).length;
    const rejectedReasons = concurrent.filter((r) => r.status === "rejected").map((r) => r.reason?.code);
    assert(finalizedCount === 1, "Concurrent finalizations apply the effect exactly once");
    assert(
      rejectedReasons.every((code) => code === "ERR_PAYMENT_CONFLICT"),
      "Any concurrent loser fails with a retryable conflict (not a silent double effect)"
    );
    const payment3After = await Payment.findById(payment3._id).lean();
    assert(
      payment3After.paymentStatus === "completed" && (await Order.findById(order3Id).lean()).paymentStatus === "completed",
      "Concurrent finalization leaves a consistent completed state"
    );

    // 4. Two different Payment attempts for the same Order.
    const order4Id = await insertOrder({});
    const payment4a = await insertPayment(order4Id);
    const payment4b = await insertPayment(order4Id);
    const order4 = await Order.findById(order4Id).lean();
    await finalizeVerifiedPayment(verifiedFor(payment4a, order4));
    const error4 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(payment4b, order4)),
      { statusCode: 409, code: "ERR_ORDER_ALREADY_PAID" }
    );
    assert(error4 !== null, "A second Payment attempt cannot complete an already-paid Order");
    assert((await Payment.findById(payment4b._id).lean()).paymentStatus === "pending", "The losing Payment attempt stays pending");

    // 5. Already-completed Order protection (order paid manually, payment pending).
    const order5Id = await insertOrder({ paymentStatus: "completed" });
    const payment5 = await insertPayment(order5Id);
    const order5 = await Order.findById(order5Id).lean();
    const error5 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(payment5, order5)),
      { statusCode: 409, code: "ERR_ORDER_ALREADY_PAID" }
    );
    assert(error5 !== null, "Already-completed Order is protected");

    // 6. Buyer mismatch.
    const order6Id = await insertOrder({});
    const payment6 = await insertPayment(order6Id);
    const order6 = await Order.findById(order6Id).lean();
    const error6 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(payment6, { ...order6, buyer: "someone_else" })),
      { statusCode: 500, code: "ERR_BUYER_MISMATCH" }
    );
    assert(error6 !== null, "Buyer mismatch rejected");

    // 7. Payment/Order reference mismatch.
    const order7Id = await insertOrder({});
    const payment7 = await insertPayment(order7Id);
    const order7 = await Order.findById(order7Id).lean();
    const error7 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(payment7, order7, { order: { ...verifiedFor(payment7, order7).order, id: new mongoose.Types.ObjectId().toString() } })),
      { statusCode: 500, code: "ERR_ORDER_MISMATCH" }
    );
    assert(error7 !== null, "Payment/Order reference mismatch rejected");

    // 8. Missing Payment.
    const ghostOrder = await insertOrder({});
    const error8 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor({ _id: new mongoose.Types.ObjectId(), sslcommerz_tran_id: "GHOST", amount: 125050, currency: "BDT", paymentStatus: "pending" }, ghostOrder)),
      { statusCode: 404, code: "ERR_PAYMENT_NOT_FOUND" }
    );
    assert(error8 !== null, "Missing Payment rejected with 404");

    // 9. Missing Order.
    const orphanPayment = await insertPayment(new mongoose.Types.ObjectId());
    const error9 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(orphanPayment, { _id: orphanPayment.order, buyer: BUYER, total: 125050, paymentStatus: "pending", orderStatus: "pending" })),
      { statusCode: 404, code: "ERR_ORDER_NOT_FOUND" }
    );
    assert(error9 !== null, "Missing Order rejected with 404");

    // 10. Mid-operation failure: no partial updates (transaction rollback).
    const order10Id = await insertOrder({});
    const payment10 = await insertPayment(order10Id);
    const order10 = await Order.findById(order10Id).lean();
    const error10 = await expectAsyncError(
      () => finalizeVerifiedPayment(verifiedFor(payment10, order10), {
        now: () => {
          throw new Error("simulated clock failure mid-operation");
        },
      })
    );
    const order10After = await Order.findById(order10Id).lean();
    const payment10After = await Payment.findById(payment10._id).lean();
    assert(
      error10 !== null &&
        order10After.paymentStatus === "pending" &&
        payment10After.paymentStatus === "pending",
      "Mid-operation failure leaves NO partial updates (both records unchanged)"
    );

    // 11. Non-transactional fallback path (sessionFactory returns null):
    //     still completes exactly once and stays idempotent.
    const order11Id = await insertOrder({});
    const payment11 = await insertPayment(order11Id);
    const order11 = await Order.findById(order11Id).lean();
    const noSession = { sessionFactory: async () => null };
    const result11 = await finalizeVerifiedPayment(verifiedFor(payment11, order11), noSession);
    const result11b = await finalizeVerifiedPayment(verifiedFor(payment11, order11), noSession);
    assert(
      result11.finalized === true && result11b.alreadyCompleted === true,
      "Without transactions the conditional-update path completes once and is idempotent"
    );

    await Payment.deleteMany({});
    await Order.deleteMany({});
  } finally {
    await Payment.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Payment finalization test results");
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
