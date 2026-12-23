// Admin order routes for PixelMart.
// Handles admin order inspection and status management.

import { Router } from "express";
import {
  getAdminOrder,
  updateAdminOrderStatus,
  listAdminOrders,
} from "../controllers/adminOrder.controller.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";

export const adminOrderRouter = Router();

// All admin order routes require authentication, admin role, and not blocked
adminOrderRouter.use(requireAuth());
adminOrderRouter.use(requireRole("admin"));
adminOrderRouter.use(requireNotBlocked());

/** GET /api/admin/orders/:id - Admin retrieves full order details */
adminOrderRouter.get("/:id", getAdminOrder);

/** PATCH /api/admin/orders/:id/status - Admin updates order status */
adminOrderRouter.patch("/:id/status", updateAdminOrderStatus);

/** GET /api/admin/orders - Admin lists all orders with pagination and filtering */
adminOrderRouter.get("/", listAdminOrders);