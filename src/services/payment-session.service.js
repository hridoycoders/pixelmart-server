// Payment session service for PixelMart (backend-only).
// Initiates an SSLCOMMERZ hosted-checkout session for a persisted order.
//
// This service NEVER marks a payment completed or an order paid.
// The order stays pending until a later task performs server-side
// transaction verification against SSLCOMMERZ.

import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import { env } from "../config/env.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { AppError } from "../utils/AppError.js";
import { formatPoishaToTaka, isValidPoishaAmount } from "../utils/money.js";
import { createSslcommerzClient } from "./sslcommerz.client.js";

/** Window in which an existing pending attempt counts as "in progress". */
export const ACTIVE_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

/** Maximum tran_id length supported by SSLCOMMERZ. */
export const MAX_TRAN_ID_LENGTH = 30;

/**
 * Generate a cryptographically random, unique transaction ID (max 30 chars).
 * Format: PM + base36 timestamp + 16 hex chars from crypto.randomBytes.
 * @returns {string}
 */
export function generateTranId() {
  const time = Date.now().toString(36).toUpperCase();
  const random = randomBytes(8).toString("hex").toUpperCase();
  const tranId = `PM${time}${random}`;
  return tranId.slice(0, MAX_TRAN_ID_LENGTH);
}

/**
 * Validate and normalize customer data required by SSLCOMMERZ.
 * Never invents names, emails, or addresses - missing data is a clear error.
 *
 * @param {object} customer
 * @returns {{ name: string, email: string, phone: string, address1: string, city: string, country: string }}
 * @throws {AppError} 400 when required customer data is missing/invalid
 */
export function validateCustomer(customer) {
  const errors = [];
  const c = customer && typeof customer === "object" ? customer : {};

  const name = typeof c.name === "string" ? c.name.trim() : "";
  const email = typeof c.email === "string" ? c.email.trim() : "";
  const phone = typeof c.phone === "string" ? c.phone.trim() : "";
  const address1 = typeof c.address1 === "string" ? c.address1.trim() : "";
  const city = typeof c.city === "string" ? c.city.trim() : "";
  const country = typeof c.country === "string" && c.country.trim() ? c.country.trim() : "Bangladesh";

  if (!name) errors.push({ path: "customer.name", message: "Customer name is required" });
  if (!email) {
    errors.push({ path: "customer.email", message: "Customer email is required" });
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push({ path: "customer.email", message: "Customer email is invalid" });
  }
  if (!phone) {
    errors.push({ path: "customer.phone", message: "Customer phone is required" });
  } else if (!/^\+?[0-9][0-9\s-]{5,19}$/.test(phone)) {
    errors.push({ path: "customer.phone", message: "Customer phone is invalid" });
  }
  if (!address1) errors.push({ path: "customer.address1", message: "Customer address is required" });
  if (!city) errors.push({ path: "customer.city", message: "Customer city is required" });

  if (errors.length > 0) {
    throw new AppError(400, "Invalid customer information for payment", "ERR_INVALID_CUSTOMER");
  }

  return { name, email, phone, address1, city, country };
}

/**
 * Build the SSLCOMMERZ session request parameters from persisted data.
 * Pure function - the amount always comes from the persisted order.
 *
 * @param {object} args
 * @param {object} args.order - Persisted order document (total in poisha)
 * @param {object} args.payment - Persisted payment attempt (tran_id, _id)
 * @param {object} args.customer - Normalized customer (see validateCustomer)
 * @param {object} args.config - SSLCOMMERZ config (env.sslcommerz shape)
 * @returns {object} Form parameters
 */
export function buildSessionParams({ order, payment, customer, config }) {
  const itemCount = Array.isArray(order?.items)
    ? order.items.reduce((sum, item) => sum + (Number.isSafeInteger(item?.quantity) ? item.quantity : 0), 0)
    : 0;

  const params = {
    store_id: config.storeId,
    store_passwd: config.storePassword,
    total_amount: formatPoishaToTaka(order.total),
    currency: "BDT",
    tran_id: payment.sslcommerz_tran_id,
    success_url: config.returnUrl,
    fail_url: config.failUrl,
    cancel_url: config.cancelUrl,
    ipn_url: config.ipnUrl,
    cus_name: customer.name,
    cus_email: customer.email,
    cus_phone: customer.phone,
    cus_add1: customer.address1,
    cus_city: customer.city,
    cus_country: customer.country,
    product_name: "PixelMart digital order",
    product_category: "digital-goods",
    product_profile: "non-physical-goods",
    shipping_method: "NO",
    // Internal reference for reconciliation. Callback values are never trusted.
    value_a: payment._id ? String(payment._id) : undefined,
  };

  if (itemCount > 0) {
    params.num_of_item = itemCount;
  }

  return params;
}

function isHttpUrl(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validate the SSLCOMMERZ session response.
 * Only a SUCCESS status with a valid GatewayPageURL is accepted.
 *
 * When rejected, `ambiguous` indicates whether the gateway may still have
 * created a session (true) or definitively rejected the request (false).
 *
 * @param {object} response - Parsed gateway response (sanitized)
 * @returns {{ ok: true, gatewayPageURL: string, sessionKey: string } | { ok: false, reason: string, ambiguous: boolean }}
 */
export function validateSessionResponse(response) {
  if (!response || typeof response !== "object") {
    return { ok: false, reason: "malformed gateway response", ambiguous: true };
  }
  if (response.status !== "SUCCESS") {
    const reason =
      typeof response.failedreason === "string" && response.failedreason.trim()
        ? response.failedreason.trim().slice(0, 200)
        : `gateway status ${String(response.status).slice(0, 50)}`;
    // The gateway explicitly reported a non-success status: definitive.
    return { ok: false, reason, ambiguous: false };
  }
  if (!isHttpUrl(response.GatewayPageURL)) {
    // SUCCESS without a usable URL: a session may exist but cannot be reached.
    return { ok: false, reason: "missing or invalid GatewayPageURL", ambiguous: true };
  }
  return {
    ok: true,
    gatewayPageURL: response.GatewayPageURL,
    sessionKey: typeof response.sessionkey === "string" ? response.sessionkey : "",
  };
}

/**
 * Initiate a payment session for a buyer's persisted order.
 *
 * @param {object} input
 * @param {string} input.buyerId - Authenticated Better Auth user ID (from session)
 * @param {string} input.orderId - Persisted order ID
 * @param {object} input.customer - Customer info (validated, never invented)
 * @param {object} [deps]
 * @param {object} [deps.client] - SSLCOMMERZ client (injectable for tests)
 * @param {object} [deps.config] - SSLCOMMERZ config (defaults to env.sslcommerz)
 * @returns {Promise<{ paymentId: string, tranId: string, gatewayPageURL: string }>}
 */
export async function initiatePaymentSession(input, deps = {}) {
  const { buyerId, orderId, customer } = input || {};
  const config = deps.config ?? env.sslcommerz;

  // 1. Payment configuration must be ready.
  if (!config || config.isReady !== true) {
    throw new AppError(503, "Payment gateway is not configured", "ERR_PAYMENT_UNAVAILABLE");
  }

  if (typeof buyerId !== "string" || buyerId.trim() === "") {
    throw new AppError(401, "Authenticated buyer is required", "ERR_UNAUTHENTICATED");
  }
  if (!mongoose.isValidObjectId(orderId)) {
    throw new AppError(400, "Invalid order ID", "ERR_INVALID_ORDER_ID");
  }

  // Customer data validated before touching the database.
  const customerData = validateCustomer(customer);

  const client = deps.client ?? createSslcommerzClient({ config });

  // 2. Load the order.
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found", "ERR_ORDER_NOT_FOUND");
  }

  // 3. Ownership.
  if (order.buyer !== buyerId) {
    throw new AppError(403, "You do not own this order", "ERR_ORDER_FORBIDDEN");
  }

  // 4. Eligibility.
  if (order.orderStatus === "cancelled") {
    throw new AppError(400, "Order is cancelled and cannot be paid", "ERR_ORDER_CANCELLED");
  }
  if (order.paymentStatus !== "pending") {
    throw new AppError(400, "Order is not awaiting payment", "ERR_ORDER_NOT_PAYABLE");
  }

  // 5. Amount derived exclusively from the persisted order.
  if (!isValidPoishaAmount(order.total)) {
    throw new AppError(500, "Persisted order total is invalid", "ERR_INVALID_ORDER_TOTAL");
  }

  // 6. Concurrency guard: reject when a recent pending attempt exists.
  //    Best-effort (application level); deliberately no unique order index,
  //    so legitimate retries after a failed attempt remain possible.
  const activeAttempt = await Payment.findOne({
    order: order._id,
    paymentStatus: "pending",
    createdAt: { $gte: new Date(Date.now() - ACTIVE_ATTEMPT_WINDOW_MS) },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (activeAttempt) {
    throw new AppError(409, "A payment attempt is already in progress for this order", "ERR_PAYMENT_IN_PROGRESS");
  }

  // 7. Create the pending attempt BEFORE calling the gateway.
  let attempt = null;
  for (let i = 0; i < 2 && attempt === null; i++) {
    const tranId = generateTranId();
    try {
      attempt = await Payment.create({
        order: order._id,
        buyer: buyerId,
        amount: order.total,
        currency: "BDT",
        paymentStatus: "pending",
        gateway: "sslcommerz",
        gateway_status: "pending",
        sslcommerz_tran_id: tranId,
      });
    } catch (error) {
      // A duplicate tran_id collision is astronomically unlikely; retry once
      // with a brand-new ID. Never reuse the collided ID.
      if (error?.code === 11000 && i === 0) continue;
      throw error;
    }
  }
  if (!attempt) {
    throw new AppError(500, "Could not create a payment attempt", "ERR_PAYMENT_ATTEMPT_FAILED");
  }

  // 8. Call the gateway.
  const params = buildSessionParams({ order, payment: attempt, customer: customerData, config });

  let gatewayResponse;
  try {
    gatewayResponse = await client.createSession(params);
  } catch (error) {
    const ambiguous = error?.ambiguous === true;
    if (ambiguous) {
      // The gateway may have created a session that we never saw.
      // Do NOT mark the attempt failed: keep it pending/unknown so a later
      // verified callback or IPN can reconcile it by tran_id. The tran_id is
      // never reused and the request is never retried automatically.
      attempt.failure_reason = "ambiguous_gateway_timeout_or_network_error";
    } else {
      attempt.paymentStatus = "failed";
      attempt.failure_reason = "gateway_request_failed";
    }
    await attempt.save();

    throw new AppError(
      502,
      ambiguous
        ? "Payment gateway did not respond; payment outcome is unconfirmed"
        : "Payment gateway request failed",
      ambiguous ? "ERR_GATEWAY_AMBIGUOUS" : "ERR_GATEWAY_FAILED"
    );
  }

  // 9. Validate the gateway response.
  const validation = validateSessionResponse(gatewayResponse);
  if (!validation.ok) {
    if (validation.ambiguous) {
      // A session may exist even though the response was unusable: keep the
      // attempt pending/unknown for later reconciliation by tran_id.
      attempt.failure_reason = `ambiguous_${validation.reason}`.slice(0, 200);
    } else {
      attempt.paymentStatus = "failed";
      attempt.gateway_status = "failed";
      attempt.failure_reason = validation.reason;
    }
    await attempt.save();

    throw new AppError(502, "Payment gateway rejected the session request", "ERR_GATEWAY_SESSION_REJECTED");
  }

  // 10. Save the session identifier. The attempt stays pending.
  if (validation.sessionKey) {
    attempt.sslcommerz_session_key = validation.sessionKey;
  }
  await attempt.save();

  // 11. Return only safe data for the controller.
  return {
    paymentId: attempt._id.toString(),
    tranId: attempt.sslcommerz_tran_id,
    gatewayPageURL: validation.gatewayPageURL,
  };
}
