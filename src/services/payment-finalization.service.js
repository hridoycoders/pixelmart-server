// Payment finalization service for PixelMart (backend-only).
// Applies a TRUSTED verified result (from payment-verification.service.js)
// to the persisted Payment and Order records.
//
// State transition rules (the only transitions this service performs):
//   Payment.paymentStatus : pending  -> completed   (conditional, never twice)
//   Payment.gateway_status: pending  -> completed   (conditional, never twice)
//   Payment.gateway_response_reference = verified val_id
//   Payment.verified_at               = verification timestamp
//   Order.paymentStatus   : != completed -> completed (claimed atomically)
//
// Explicitly NOT changed: Order.orderStatus, commission, seller allocations,
// price snapshots, order totals, payment amounts.
//
// Atomicity:
// - When MongoDB transactions are supported (replica set / mongos), the Order
//   claim and Payment completion commit together or not at all.
// - On standalone MongoDB (no transactions), the same conditional updates run
//   without a transaction. The Order claim is a single atomic document update,
//   so two different Payment attempts can never both complete the same Order.
//   Residual risk: a mid-operation database failure after the Order claim can
//   leave the Order paid while the Payment is pending; the code attempts a
//   compensation revert in that case, and this is documented as a limitation.

import mongoose from "mongoose";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { AppError } from "../utils/AppError.js";

const VALID_VALIDATION_STATUSES = ["VALID", "VALIDATED"];

/**
 * Validate that the input is a trusted verified result produced by
 * verifyTransaction(). Rejects anything else.
 * @param {object} verified
 */
function assertTrustedVerifiedResult(verified) {
  const invalid = () =>
    new AppError(400, "A trusted verified payment result is required", "ERR_UNVERIFIED_PAYMENT");

  if (!verified || typeof verified !== "object" || verified.verified !== true) {
    throw invalid();
  }
  if (
    !mongoose.isValidObjectId(verified.payment?.id) ||
    !mongoose.isValidObjectId(verified.order?.id)
  ) {
    throw invalid();
  }
  const gateway = verified.gateway;
  if (
    !gateway ||
    typeof gateway.valId !== "string" ||
    gateway.valId.trim() === "" ||
    typeof gateway.tranId !== "string" ||
    gateway.tranId.trim() === "" ||
    !VALID_VALIDATION_STATUSES.includes(gateway.status) ||
    !Number.isSafeInteger(gateway.amount) ||
    gateway.amount <= 0 ||
    gateway.currency !== "BDT"
  ) {
    throw invalid();
  }
}

function isTransactionUnsupported(error) {
  return (
    error?.code === 20 ||
    /Transaction numbers are only allowed on a replica set member or mongos|Transactions are not supported/i.test(
      error?.message || ""
    )
  );
}

function isWriteConflict(error) {
  return (
    error?.code === 112 ||
    (typeof error?.hasErrorLabel === "function" && error.hasErrorLabel("TransientTransactionError")) ||
    /WriteConflict/i.test(error?.message || "")
  );
}

function idempotentResult(payment, order) {
  return {
    finalized: false,
    alreadyCompleted: true,
    paymentId: String(payment._id),
    orderId: String(order._id),
    paymentStatus: payment.paymentStatus,
    orderPaymentStatus: order.paymentStatus,
  };
}

/**
 * Apply the finalization using conditional updates.
 * @param {object} verified - Trusted verified result
 * @param {object} options
 * @param {import('mongoose').ClientSession|null} options.session
 * @param {() => Date} options.now
 */
async function applyFinalization(verified, { session, now }) {
  const paymentId = verified.payment.id;
  const expectedOrderId = verified.order.id;

  // 1./2. Recheck persisted records.
  const payment = await Payment.findById(paymentId).session(session);
  if (!payment) {
    throw new AppError(404, "Payment not found", "ERR_PAYMENT_NOT_FOUND");
  }

  const order = await Order.findById(payment.order).session(session);
  if (!order) {
    throw new AppError(404, "Order not found for this payment", "ERR_ORDER_NOT_FOUND");
  }

  // 3. Buyer and order relationships.
  if (String(payment.order) !== String(order._id) || String(order._id) !== String(expectedOrderId)) {
    throw new AppError(500, "Payment/Order reference mismatch", "ERR_ORDER_MISMATCH");
  }
  if (payment.buyer !== order.buyer || order.buyer !== verified.order.buyer) {
    throw new AppError(500, "Buyer mismatch between payment, order and verified result", "ERR_BUYER_MISMATCH");
  }

  // 4. Transaction identity and financial consistency.
  if (payment.sslcommerz_tran_id !== verified.gateway.tranId) {
    throw new AppError(400, "Transaction ID mismatch", "ERR_TRAN_ID_MISMATCH");
  }
  if (payment.amount !== verified.gateway.amount) {
    throw new AppError(400, "Amount mismatch", "ERR_AMOUNT_MISMATCH");
  }
  if (payment.currency !== verified.gateway.currency) {
    throw new AppError(400, "Currency mismatch", "ERR_CURRENCY_MISMATCH");
  }
  if (!Number.isSafeInteger(order.total) || order.total !== payment.amount) {
    throw new AppError(500, "Order total and payment amount are inconsistent", "ERR_ORDER_AMOUNT_MISMATCH");
  }

  // 5. Idempotency: a repeated request for the same completed payment.
  if (payment.paymentStatus === "completed") {
    return idempotentResult(payment, order);
  }

  // Already-paid order protection: never complete a second payment.
  if (order.paymentStatus === "completed") {
    throw new AppError(409, "Order is already paid", "ERR_ORDER_ALREADY_PAID");
  }

  // 6. Claim the Order atomically. Only one Payment attempt can flip it.
  const orderClaim = await Order.updateOne(
    { _id: order._id, paymentStatus: { $ne: "completed" } },
    { $set: { paymentStatus: "completed" } },
    { session }
  );

  if (orderClaim.modifiedCount === 0) {
    const currentPayment = await Payment.findById(payment._id).session(session);
    if (currentPayment?.paymentStatus === "completed") {
      // Same payment completed concurrently: idempotent success.
      const currentOrder = await Order.findById(order._id).session(session);
      return idempotentResult(currentPayment, currentOrder ?? order);
    }
    throw new AppError(409, "Order is already paid", "ERR_ORDER_ALREADY_PAID");
  }

  // 7./8. Complete the Payment with the verified gateway reference.
  let paymentUpdate;
  try {
    paymentUpdate = await Payment.updateOne(
      { _id: payment._id, paymentStatus: { $ne: "completed" } },
      {
        $set: {
          paymentStatus: "completed",
          gateway_status: "completed",
          gateway_response_reference: verified.gateway.valId,
          verified_at: now(),
        },
      },
      { session }
    );
  } catch (error) {
    // Without a transaction the Order claim cannot roll back automatically:
    // revert it only when no payment for this order has been completed.
    if (!session) {
      const anyCompleted = await Payment.findOne({ order: order._id, paymentStatus: "completed" }).lean();
      if (!anyCompleted) {
        await Order.updateOne(
          { _id: order._id, paymentStatus: "completed" },
          { $set: { paymentStatus: "pending" } }
        ).catch(() => {});
      }
    }
    throw error;
  }

  if (paymentUpdate.modifiedCount === 0) {
    // The same payment was completed concurrently: idempotent success.
    const currentPayment = await Payment.findById(payment._id).session(session);
    const currentOrder = await Order.findById(order._id).session(session);
    return idempotentResult(currentPayment ?? payment, currentOrder ?? order);
  }

  return {
    finalized: true,
    alreadyCompleted: false,
    paymentId: String(payment._id),
    orderId: String(order._id),
    paymentStatus: "completed",
    orderPaymentStatus: "completed",
  };
}

/**
 * Finalize a verified payment.
 *
 * @param {object} verified - Trusted result from verifyTransaction()
 * @param {object} [deps]
 * @param {() => Date} [deps.now] - Clock (injectable for tests)
 * @param {() => Promise<import('mongoose').ClientSession>} [deps.sessionFactory]
 * @returns {Promise<object>} Finalization result
 */
export async function finalizeVerifiedPayment(verified, deps = {}) {
  assertTrustedVerifiedResult(verified);

  const now = deps.now ?? (() => new Date());
  const sessionFactory = deps.sessionFactory ?? (() => mongoose.startSession());

  let session = null;
  try {
    session = await sessionFactory();
  } catch {
    session = null;
  }

  if (!session) {
    return applyFinalization(verified, { session: null, now });
  }

  try {
    session.startTransaction();
    const result = await applyFinalization(verified, { session, now });
    await session.commitTransaction();
    return result;
  } catch (error) {
    await session.abortTransaction().catch(() => {});

    if (isTransactionUnsupported(error)) {
      // Standalone MongoDB: documented fallback without atomicity guarantees.
      return applyFinalization(verified, { session: null, now });
    }

    if (isWriteConflict(error)) {
      const current = await Payment.findById(verified.payment.id).lean();
      if (current?.paymentStatus === "completed") {
        const currentOrder = await Order.findById(current.order).lean();
        return idempotentResult(current, currentOrder ?? { _id: current.order, paymentStatus: "unknown" });
      }
      throw new AppError(409, "Concurrent payment update detected; retry", "ERR_PAYMENT_CONFLICT");
    }

    throw error;
  } finally {
    session.endSession();
  }
}
