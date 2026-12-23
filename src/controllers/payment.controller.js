// Payment controller for PixelMart.
// Connects the SSLCOMMERZ payment-session service to the Buyer API.
//
// Security notes:
// - Buyer identity comes exclusively from the verified Better Auth session
//   (req.user set by requireAuth), never from the request body.
// - Only orderId and the buyer's own contact details are accepted; strict
//   schema validation rejects amount, currency, buyer ID, seller ID,
//   commission, transaction ID or gateway credentials supplied by clients.
// - No gateway secret is ever returned to the client.

import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { initiatePaymentSchema } from "../middleware/validation.mjs";
import { initiatePaymentSession } from "../services/payment-session.service.js";

/**
 * POST /api/buyer/payments/initiate
 * Requires: authenticated Buyer, not blocked (enforced by route middleware).
 *
 * Body: { orderId: string, customer: { name, email, phone, address1, city, country? } }
 * Returns: 201 with the hosted SSLCOMMERZ checkout URL and safe metadata.
 *
 * The payment attempt stays pending and the order stays unpaid: only a later
 * server-side verified gateway transaction may complete the payment.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export async function initiateBuyerPayment(req, res) {
  // 1. Authenticated Buyer identity from the verified session only.
  const buyerId = req.user?.id;
  if (typeof buyerId !== "string" || buyerId.trim() === "") {
    throw new AppError(401, "Authenticated buyer is required", "ERR_UNAUTHENTICATED");
  }

  // 2. Validate the request body (strict: unknown fields are rejected).
  const parsed = initiatePaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((err) => ({
      path: err.path.join("."),
      message: err.message,
    }));
    const validationError = new AppError(400, "Validation failed", "ERR_VALIDATION");
    validationError.errors = errors;
    throw validationError;
  }

  const { orderId, customer } = parsed.data;

  // 3. Delegate to the payment-session service. It independently re-enforces
  //    order existence, ownership, eligibility and server-side amounts.
  const result = await initiatePaymentSession({ buyerId, orderId, customer });

  // 4. Return only safe data needed by the frontend.
  return success(
    res,
    201,
    {
      payment: {
        paymentId: result.paymentId,
        tranId: result.tranId,
        gatewayPageURL: result.gatewayPageURL,
      },
    },
    null,
    "Payment session initiated successfully"
  );
}
