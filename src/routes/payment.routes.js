// Payment routes for PixelMart.
// Buyer-only payment initiation. Callbacks, IPN and completion belong to
// later tasks.
//
// Authorization:
// - requireAuth       : verified Better Auth session (401 otherwise)
// - requireRole("buyer"): Sellers and Admins are rejected (403)
// - requireNotBlocked : blocked accounts are rejected (403)
//
// Order ownership is enforced independently inside the payment-session
// service (never by the known-buggy requireOwnership middleware).

import { Router } from "express";
import { initiateBuyerPayment } from "../controllers/payment.controller.js";
import { requireAuth, requireRole, requireNotBlocked } from "../middleware/auth.mjs";

export const buyerPaymentRouter = Router();

buyerPaymentRouter.use(requireAuth());
buyerPaymentRouter.use(requireRole("buyer"));
buyerPaymentRouter.use(requireNotBlocked());

/** POST /initiate - Start an SSLCOMMERZ hosted checkout session for an owned order */
buyerPaymentRouter.post("/initiate", initiateBuyerPayment);
