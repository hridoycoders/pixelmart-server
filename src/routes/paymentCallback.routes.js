// SSLCOMMERZ callback & IPN routes for PixelMart.
//
// These routes are PUBLIC by design: they are called by the gateway (and the
// buyer's browser after the hosted checkout), so no Buyer/Seller/Admin session
// or role middleware is applied. Authentication never comes from these routes -
// trust is established exclusively through server-side Order Validation.
//
// Paths match the callback URLs configured in env.sslcommerz
// (SSLCOMMERZ_RETURN_URL / FAIL_URL / CANCEL_URL / IPN_URL).

import { Router } from "express";
import express from "express";
import {
  handleSuccessCallback,
  handleFailureCallback,
  handleCancelCallback,
  handleIpn,
} from "../controllers/paymentCallback.controller.js";

export const paymentCallbackRouter = Router();

// SSLCOMMERZ posts form-encoded payloads (IPN and success/fail/cancel POSTs).
paymentCallbackRouter.use(express.urlencoded({ extended: false }));

/** Success callback - verifies server-to-server, then finalizes idempotently. */
paymentCallbackRouter.get("/success", handleSuccessCallback);
paymentCallbackRouter.post("/success", handleSuccessCallback);

/** Failure callback - untrusted redirect; never mutates payment state. */
paymentCallbackRouter.get("/failure", handleFailureCallback);
paymentCallbackRouter.post("/failure", handleFailureCallback);

/** Cancel callback - untrusted redirect; never mutates payment state. */
paymentCallbackRouter.get("/cancel", handleCancelCallback);
paymentCallbackRouter.post("/cancel", handleCancelCallback);

/** IPN - server-to-server notification, validated like the success callback. */
paymentCallbackRouter.post("/ipn", handleIpn);
