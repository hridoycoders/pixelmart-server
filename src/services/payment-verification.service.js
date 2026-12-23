// Payment verification service for PixelMart (backend-only).
// Verifies an SSLCOMMERZ transaction server-to-server via the official
// Order Validation API, then matches it against persisted Payment/Order data.
//
// SCOPE: this service only VERIFIES. It never marks a Payment completed or an
// Order paid - idempotent finalization is implemented in a later task.
//
// Trust model:
// - Browser redirect parameters, client amounts, buyer IDs and order totals
//   are never trusted.
// - The gateway response is untrusted until every field is matched against
//   persisted records.

import { env } from "../config/env.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { AppError } from "../utils/AppError.js";
import { parseTakaToPoisha } from "../utils/money.js";
import { createSslcommerzClient, GatewayError } from "./sslcommerz.client.js";

/** Gateway statuses accepted as a successful validation. */
export const VALID_VALIDATION_STATUSES = Object.freeze(["VALID", "VALIDATED"]);

/**
 * Verify a parsed validation response against persisted Payment/Order data.
 * Pure function (no I/O) so it can be unit-tested exhaustively.
 *
 * @param {object} args
 * @param {object} args.response - Parsed Order Validation API response
 * @param {string} args.requestedValId - val_id that was submitted to the gateway
 * @param {object} args.payment - Persisted Payment attempt
 * @param {object} args.order - Persisted Order referenced by the Payment
 * @returns {{ status: string, valId: string, tranId: string, amountPoisha: number, currency: string, alreadyCompleted: boolean }}
 * @throws {AppError} With a specific code for each failure class
 */
export function verifyValidationResponse({ response, requestedValId, payment, order }) {
  if (!response || typeof response !== "object") {
    throw new AppError(502, "Validation response is malformed", "ERR_VALIDATION_MALFORMED");
  }

  // 1. Accepted successful status only.
  const status = typeof response.status === "string" ? response.status.trim().toUpperCase() : "";
  if (!VALID_VALIDATION_STATUSES.includes(status)) {
    throw new AppError(400, `Transaction is not valid: ${status || "missing status"}`, "ERR_TRANSACTION_INVALID");
  }

  // 3. val_id present and matching the requested one.
  const valId = typeof response.val_id === "string" ? response.val_id.trim() : "";
  if (!valId) {
    throw new AppError(502, "Validation response is missing val_id", "ERR_VALIDATION_MALFORMED");
  }
  if (valId !== requestedValId) {
    throw new AppError(400, "Validation response val_id does not match the request", "ERR_VAL_ID_MISMATCH");
  }

  // 2. tran_id must match the persisted Payment attempt exactly.
  const tranId = typeof response.tran_id === "string" ? response.tran_id.trim() : "";
  if (!tranId || tranId !== payment.sslcommerz_tran_id) {
    throw new AppError(400, "Transaction ID mismatch", "ERR_TRAN_ID_MISMATCH");
  }

  // 9. Payment/Order relationship consistency.
  if (String(payment.order) !== String(order._id)) {
    throw new AppError(500, "Payment/Order relationship mismatch", "ERR_ORDER_MISMATCH");
  }

  // 8. Payment buyer must match the Order buyer.
  if (payment.buyer !== order.buyer) {
    throw new AppError(500, "Payment buyer does not match order buyer", "ERR_BUYER_MISMATCH");
  }

  // 5. Currency must match the persisted Payment currency (BDT).
  const currency = typeof response.currency === "string" ? response.currency.trim().toUpperCase() : "";
  if (!currency) {
    throw new AppError(502, "Validation response is missing currency", "ERR_VALIDATION_MALFORMED");
  }
  if (currency !== payment.currency) {
    throw new AppError(400, "Currency mismatch", "ERR_CURRENCY_MISMATCH");
  }

  // 4. Amount must match the persisted Payment amount (poisha), compared as
  //    safe integers after exact taka->poisha conversion.
  let amountPoisha;
  try {
    amountPoisha = parseTakaToPoisha(response.amount);
  } catch {
    throw new AppError(502, "Validation response amount is malformed", "ERR_VALIDATION_MALFORMED");
  }
  if (!Number.isSafeInteger(payment.amount)) {
    throw new AppError(500, "Persisted payment amount is invalid", "ERR_INVALID_PAYMENT_AMOUNT");
  }
  if (amountPoisha !== payment.amount) {
    throw new AppError(400, "Amount mismatch", "ERR_AMOUNT_MISMATCH");
  }

  // 10. The transaction must not already be applied elsewhere.
  const alreadyCompleted = payment.paymentStatus === "completed";
  if (!alreadyCompleted && order.paymentStatus === "completed") {
    throw new AppError(409, "Order was already paid by another transaction", "ERR_ORDER_ALREADY_PAID");
  }

  return { status, valId, tranId, amountPoisha, currency, alreadyCompleted };
}

/**
 * Verify a transaction by val_id against the official SSLCOMMERZ Order
 * Validation API and persisted records.
 *
 * Read-only: never mutates Payment or Order documents.
 *
 * @param {object} input
 * @param {string} input.val_id - Validation ID from the SSLCOMMERZ response
 * @param {object} [deps]
 * @param {object} [deps.client] - SSLCOMMERZ client (injectable for tests)
 * @param {object} [deps.config] - SSLCOMMERZ config (defaults to env.sslcommerz)
 * @returns {Promise<object>} Structured verified result for callback/IPN handlers
 */
export async function verifyTransaction(input, deps = {}) {
  const valId = typeof input?.val_id === "string" ? input.val_id.trim() : "";
  const config = deps.config ?? env.sslcommerz;

  if (!config || config.isReady !== true) {
    throw new AppError(503, "Payment gateway is not configured", "ERR_PAYMENT_UNAVAILABLE");
  }
  if (!valId) {
    throw new AppError(400, "val_id is required", "ERR_INVALID_VAL_ID");
  }

  const client = deps.client ?? createSslcommerzClient({ config });

  // 1. Retrieve the official validation response server-to-server.
  //    An outage or malformed response NEVER means the payment failed.
  let response;
  try {
    response = await client.validateTransaction({ val_id: valId });
  } catch (error) {
    if (error instanceof GatewayError) {
      if (error.code === "GATEWAY_INVALID_RESPONSE") {
        throw new AppError(502, "Validation service returned a malformed response", "ERR_VALIDATION_MALFORMED");
      }
      if (error.code === "GATEWAY_INVALID_REQUEST") {
        throw new AppError(400, "Invalid validation request", "ERR_INVALID_VAL_ID");
      }
      throw new AppError(503, "Validation service is temporarily unavailable", "ERR_VALIDATION_UNAVAILABLE");
    }
    throw error;
  }

  // 2. Find the persisted Payment attempt by the gateway tran_id.
  const tranId = typeof response.tran_id === "string" ? response.tran_id.trim() : "";
  if (!tranId) {
    throw new AppError(404, "Unknown transaction", "ERR_PAYMENT_NOT_FOUND");
  }

  const payment = await Payment.findOne({ sslcommerz_tran_id: tranId });
  if (!payment) {
    throw new AppError(404, "Unknown transaction", "ERR_PAYMENT_NOT_FOUND");
  }

  // 3. Load the associated Order.
  const order = await Order.findById(payment.order);
  if (!order) {
    throw new AppError(404, "Order not found for this payment", "ERR_ORDER_NOT_FOUND");
  }

  // 4./5. Verify relationships, financial fields and status.
  const verified = verifyValidationResponse({
    response,
    requestedValId: valId,
    payment,
    order,
  });

  // 6. Structured result for future callback/IPN handlers.
  //    No status is changed here.
  return {
    verified: true,
    alreadyCompleted: verified.alreadyCompleted,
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
      status: verified.status,
      valId: verified.valId,
      tranId: verified.tranId,
      amount: verified.amountPoisha,
      currency: verified.currency,
    },
  };
}
