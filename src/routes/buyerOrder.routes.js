// Buyer order routes for PixelMart.
// Handles order creation from cart, order listing, order details, and cancellation.

import { Router } from "express";
import {
  createBuyerOrder,
  listBuyerOrders,
  getBuyerOrder,
  cancelBuyerOrder,
} from "../controllers/buyerOrder.controller.js";
import { downloadOrderItem } from "../controllers/download.controller.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";

export const buyerOrderRouter = Router();

// All buyer order routes require authentication, buyer role, and not blocked
buyerOrderRouter.use(requireAuth());
buyerOrderRouter.use(requireRole("buyer"));
buyerOrderRouter.use(requireNotBlocked());

/** GET /api/buyer/orders/:orderId/items/:productId/download - Authorized download link */
buyerOrderRouter.get("/:orderId/items/:productId/download", downloadOrderItem);

/** POST /api/buyer/orders - Create order from cart (critical financial operation) */
buyerOrderRouter.post("/", createBuyerOrder);

/** GET /api/buyer/orders - List buyer's order history with pagination and filtering */
buyerOrderRouter.get("/", listBuyerOrders);

/** GET /api/buyer/orders/:id - Get order details (owning buyer only) */
buyerOrderRouter.get("/:id", getBuyerOrder);

/** PATCH /api/buyer/orders/:id/cancel - Cancel an unpaid order */
buyerOrderRouter.patch("/:id/cancel", cancelBuyerOrder);