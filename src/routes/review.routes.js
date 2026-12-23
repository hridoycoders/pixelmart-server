// Review routes for PixelMart.
//
// Public:  GET /api/products/:productId/reviews  (approved reviews only)
// Buyer:   POST/PATCH/DELETE /api/buyer/reviews   (buyer role + not blocked)
// Admin:   GET/PATCH /api/admin/reviews           (admin moderation)

import { Router } from "express";
import {
  createBuyerReview,
  listProductReviews,
  listMyReviews,
  updateBuyerReview,
  deleteBuyerReview,
  listAdminReviews,
  moderateAdminReview,
} from "../controllers/review.controller.js";
import { requireAuth, requireRole, requireNotBlocked, requireOptionalAuth } from "../middleware/auth.mjs";

export const publicReviewRouter = Router();
export const buyerReviewRouter = Router();
export const adminReviewRouter = Router();

// ---- Public (optional auth enables the isMine flag on the caller's reviews) ----
publicReviewRouter.get("/:productId/reviews", requireOptionalAuth(), listProductReviews);

// ---- Buyer ----
buyerReviewRouter.use(requireAuth());
buyerReviewRouter.use(requireRole("buyer"));
buyerReviewRouter.use(requireNotBlocked());
buyerReviewRouter.get("/", listMyReviews);
buyerReviewRouter.post("/", createBuyerReview);
buyerReviewRouter.patch("/:reviewId", updateBuyerReview);
buyerReviewRouter.delete("/:reviewId", deleteBuyerReview);

// ---- Admin ----
adminReviewRouter.use(requireAuth());
adminReviewRouter.use(requireRole("admin"));
adminReviewRouter.get("/", listAdminReviews);
adminReviewRouter.patch("/:reviewId/moderate", moderateAdminReview);
