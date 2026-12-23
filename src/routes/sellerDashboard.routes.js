// Seller dashboard routes for PixelMart.
// Seller-only statistics derived from persisted order allocations.
//
// Authorization:
// - requireAuth        : verified Better Auth session (401 otherwise)
// - requireRole("seller"): buyers and admins are rejected (403)
// - requireNotBlocked  : blocked accounts are rejected (403)

import { Router } from "express";
import {
  getSellerOverview,
  getSellerSales,
  getSellerEarnings,
  getSellerProductPerformance,
  getSellerReviews,
} from "../controllers/sellerDashboard.controller.js";
import { requireAuth, requireRole, requireNotBlocked } from "../middleware/auth.mjs";

export const sellerDashboardRouter = Router();

sellerDashboardRouter.use(requireAuth());
sellerDashboardRouter.use(requireRole("seller"));
sellerDashboardRouter.use(requireNotBlocked());

/** GET /api/seller/dashboard/overview - Seller overview statistics */
sellerDashboardRouter.get("/overview", getSellerOverview);

/** GET /api/seller/dashboard/sales - Paginated seller sales */
sellerDashboardRouter.get("/sales", getSellerSales);

/** GET /api/seller/dashboard/earnings - Earnings summary + monthly series */
sellerDashboardRouter.get("/earnings", getSellerEarnings);

/** GET /api/seller/dashboard/products/performance - Product-wise sales */
sellerDashboardRouter.get("/products/performance", getSellerProductPerformance);

/** GET /api/seller/dashboard/reviews - Reviews on this seller's products */
sellerDashboardRouter.get("/reviews", getSellerReviews);
