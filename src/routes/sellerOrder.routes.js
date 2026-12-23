// Seller order routes for PixelMart.
// Handles seller order listing and order detail retrieval.

import { Router } from "express";
import {
  listSellerOrders,
  getSellerOrder,
} from "../controllers/sellerOrder.controller.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";

export const sellerOrderRouter = Router();

// All seller order routes require authentication, seller role, and not blocked
sellerOrderRouter.use(requireAuth());
sellerOrderRouter.use(requireRole("seller"));
sellerOrderRouter.use(requireNotBlocked());

/** GET /api/seller/orders - List seller's orders with pagination and status filtering */
sellerOrderRouter.get("/", listSellerOrders);

/** GET /api/seller/orders/:id - Get seller order details (seller own items only) */
sellerOrderRouter.get("/:id", getSellerOrder);