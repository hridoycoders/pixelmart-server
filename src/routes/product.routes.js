// Product routes for PixelMart.
// Seller: create/manage own products.
// Public: browse approved products.
// Admin: manage all products.

import { Router } from "express";
import {
  createProduct,
  createUploadUrl,
  createImageUploadUrl,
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
import { searchProducts } from "../controllers/productSearch.controller.js";
import { getProductImages, redirectProductImage } from "../controllers/productImage.controller.js";
import {
  requireAuth,
  requireNotBlocked,
  requireRole,
  requireOptionalAuth,
} from "../middleware/auth.mjs";

// ============================================================
// SELLER PRODUCT ROUTER
// ============================================================

/** Router for seller product operations.
 *  All routes are prefixed by the caller (e.g. /api/seller/products).
 */
export const sellerProductRouter = Router();
sellerProductRouter.use(requireAuth());
sellerProductRouter.use(requireNotBlocked());

/** POST /upload-url - Authorize a private file upload (seller only) */
sellerProductRouter.post(
  "/upload-url",
  requireRole("seller"),
  createUploadUrl,
);

/** POST /image-upload-url - Authorize a private thumbnail/preview upload */
sellerProductRouter.post(
  "/image-upload-url",
  requireRole("seller"),
  createImageUploadUrl,
);

/** POST / - Create a new product (approved sellers only, pending status) */
sellerProductRouter.post(
  "/",
  requireRole("seller"),
  createProduct,
);

/** GET / - List own products (paginated) */
sellerProductRouter.get(
  "/",
  requireRole("seller"),
  getSellerProducts,
);

/** GET /:id - Get own product details (ownership enforced in controller) */
sellerProductRouter.get(
  "/:id",
  requireRole("seller", "admin"),
  getSellerProduct,
);

/** PATCH /:id - Update own product (ownership enforced in controller) */
sellerProductRouter.patch(
  "/:id",
  requireRole("seller"),
  updateProduct,
);

/** DELETE /:id - Soft-delete own product (ownership enforced in controller) */
sellerProductRouter.delete(
  "/:id",
  requireRole("seller"),
  deleteProduct,
);

/** ---- PUBLIC PRODUCT ROUTER ---- */

/** Router for public product browsing (no auth required). */
export const publicProductRouter = Router();

/** GET /search - Search/filter/sort products (approved + active only) */
publicProductRouter.get(
  "/search",
  searchProducts,
);

/** GET /:productId/images - Short-lived signed image URLs */
publicProductRouter.get(
  "/:productId/images",
  requireOptionalAuth(),
  getProductImages,
);

/** GET /:productId/image/:kind - Redirect to a short-lived signed image URL */
publicProductRouter.get(
  "/:productId/image/:kind",
  requireOptionalAuth(),
  redirectProductImage,
);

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
adminProductRouter.use(requireAuth());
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