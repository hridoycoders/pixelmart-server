// Product routes for PixelMart.
// Seller: create/manage own products.
// Public: browse approved products.
// Admin: manage all products.

import { Router } from "express";
import {
  createProduct,
  getSellerProducts,
  getSellerProduct,
  updateProduct,
  deleteProduct,
  getPublicProducts,
  getPublicProduct,
  listAdminProducts,
  approveProduct,
  rejectProduct,
  suspendProduct,
  reactivateProduct,
} from "../controllers/product.controller.js";
import {
  requireAuth,
  requireNotBlocked,
  requireRole,
  requireApprovedSeller,
  requireAdmin,
  requireProductOwner,
} from "../middleware/auth.mjs";

// ============================================================
// SELLER PRODUCT ROUTER
// ============================================================

/** Router for seller product operations.
 *  All routes are prefixed by the caller (e.g. /api/seller/products).
 */
export const sellerProductRouter = Router();
sellerProductRouter.use(requireAuth);
sellerProductRouter.use(requireNotBlocked);

/** POST / - Create a new product (approved sellers only, pending status) */
sellerProductRouter.post(
  "/",
  requireApprovedSeller,
  createProduct,
);

/** GET / - List own products (paginated) */
sellerProductRouter.get(
  "/",
  requireAuth,
  requireApprovedSeller,
  getSellerProducts,
);

/** GET /:id - Get own product details */
sellerProductRouter.get(
  "/:id",
  requireAuth,
  requireProductOwner,
  getSellerProduct,
);

/** PATCH /:id - Update own product */
sellerProductRouter.patch(
  "/:id",
  requireAuth,
  requireProductOwner,
  requireNotBlocked,
  updateProduct,
);

/** DELETE /:id - Soft-delete own product */
sellerProductRouter.delete(
  "/:id",
  requireAuth,
  requireProductOwner,
  deleteProduct,
);

/** ---- PUBLIC PRODUCT ROUTER ---- */

/** Router for public product browsing (no auth required). */
export const publicProductRouter = Router();

/** GET / - Browse approved products with pagination, search, filters */
publicProductRouter.get(
  "/",
  getPublicProducts,
);

/** GET /:id - Product details (only approved & active) */
publicProductRouter.get(
  "/:id",
  getPublicProduct,
);

/** ---- ADMIN PRODUCT ROUTER ---- */

/** Router for admin product management. */
export const adminProductRouter = Router();
adminProductRouter.use(requireAuth);
adminProductRouter.use(requireRole("admin"));

/** GET / - List products (filterable by status, searchable) */
adminProductRouter.get(
  "/",
  listAdminProducts,
);

/** PATCH /:id/approve - Approve a product */
adminProductRouter.patch(
  "/:id/approve",
  approveProduct,
);

/** PATCH /:id/reject - Reject a product */
adminProductRouter.patch(
  "/:id/reject",
  rejectProduct,
);

/** PATCH /:id/suspend - Suspend a product */
adminProductRouter.patch(
  "/:id/suspend",
  suspendProduct,
);

/** PATCH /:id/reactivate - Reactivate a product */
adminProductRouter.patch(
  "/:id/reactivate",
  reactivateProduct,
);