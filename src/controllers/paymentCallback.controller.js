// SSLCOMMERZ callback & IPN controller for PixelMart.
//
// Trust model:
// - Success/failure/cancel browser redirects and IPN payloads are UNTRUSTED.
// - The only accepted proof of payment is a val_id validated server-to-server
//   by the Order Validation API (payment-verification.service.js).
// - All financial values, buyer IDs, order IDs and statuses in the payload are
//   ignored; Payment/Order are resolved from persisted records.
//
// Precise state transition rules:
// - Success callback / IPN with a VALID or VALIDATED transaction:
//     Payment.pending -> completed, Order.paymentStatus -> completed
//     (Order.orderStatus and all financial snapshots are untouched).
// - Success callback / IPN that cannot be verified: NO state change.
// - Failure / cancel callbacks: NO state change. A browser redirect is not
//   proof of a definitive gateway failure, so the Payment attempt keeps its
//   pending/unknown state (it can still be reconciled by a later verified
//   IPN if the transaction actually succeeded).
// - Already-completed payments are reported idempotently, with no duplicate
//   effects.

import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { verifyTransaction } from "../services/payment-verification.service.js";
import { finalizeVerifiedPayment } from "../services/payment-finalization.service.js";

/**
 * Extract val_id from the (untrusted) callback payload.
 * Only val_id is used - every other callback field is ignored.
 * @param {import('express').Request} req
 * @returns {string}
 */
function extractValId(req) {
  const fromBody = req.body && typeof req.body.val_id === "string" ? req.body.val_id.trim() : "";
  const fromQuery = req.query && typeof req.query.val_id === "string" ? req.query.val_id.trim() : "";
  return fromBody || fromQuery;
}

/**
 * GET|POST /api/payment/success
 * Verifies the transaction server-to-server and finalizes it idempotently.
 */
export async function handleSuccessCallback(req, res) {
  const valId = extractValId(req);
  if (!valId) {
    throw new AppError(400, "Missing val_id in callback", "ERR_INVALID_VAL_ID");
  }

  const verified = await verifyTransaction({ val_id: valId });
  const finalization = await finalizeVerifiedPayment(verified);

  if (env.paymentResultUrls.success) {
    return res.redirect(303, env.paymentResultUrls.success);
  }

  return success(
    res,
    200,
    {
      payment: { id: finalization.paymentId, paymentStatus: finalization.paymentStatus },
      order: { id: finalization.orderId, paymentStatus: finalization.orderPaymentStatus },
      finalized: finalization.finalized,
      alreadyCompleted: finalization.alreadyCompleted,
    },
    null,
    "Payment verified and completed"
  );
}

/**
 * GET|POST /api/payment/failure
 * Untrusted browser redirect: never changes Payment or Order state.
 */
export async function handleFailureCallback(req, res) {
  if (env.paymentResultUrls.failure) {
    return res.redirect(303, env.paymentResultUrls.failure);
  }
  return success(res, 200, {}, null, "Callback received; no payment state was changed");
}

/**
 * GET|POST /api/payment/cancel
 * Untrusted browser redirect: never changes Payment or Order state.
 */
export async function handleCancelCallback(req, res) {
  if (env.paymentResultUrls.cancel) {
    return res.redirect(303, env.paymentResultUrls.cancel);
  }
  return success(res, 200, {}, null, "Callback received; no payment state was changed");
}

/**
 * POST /api/payment/ipn
 * Server-to-server notification. Validated with the same verification and
 * finalization services as the success callback - never a weaker path.
 * Returns 503 when validation is temporarily unavailable so the gateway can
 * retry; never completes an order from an unverified payload.
 */
export async function handleIpn(req, res) {
  const valId = extractValId(req);
  if (!valId) {
    throw new AppError(400, "Invalid IPN notification: missing val_id", "ERR_INVALID_IPN");
  }

  const verified = await verifyTransaction({ val_id: valId });
  const finalization = await finalizeVerifiedPayment(verified);

  return success(
    res,
    200,
    {
      finalized: finalization.finalized,
      alreadyCompleted: finalization.alreadyCompleted,
    },
    null,
    "IPN processed"
  );
}
