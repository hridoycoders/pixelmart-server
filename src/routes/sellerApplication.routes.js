// Seller application routes for PixelMart.
//
// Buyer: POST /api/buyer/seller-applications, GET /me  (buyer role only)
// Admin: GET /api/admin/seller-applications,
//        PATCH /:applicationId/approve, PATCH /:applicationId/reject

import { Router } from "express";
import {
  createSellerApplication,
  getMySellerApplication,
  listSellerApplications,
  approveSellerApplication,
  rejectSellerApplication,
} from "../controllers/sellerApplication.controller.js";
import { requireAuth, requireRole, requireNotBlocked } from "../middleware/auth.mjs";

export const buyerSellerApplicationRouter = Router();
export const adminSellerApplicationRouter = Router();

// ---- Buyer ----
buyerSellerApplicationRouter.use(requireAuth());
buyerSellerApplicationRouter.use(requireRole("buyer"));
buyerSellerApplicationRouter.use(requireNotBlocked());
buyerSellerApplicationRouter.post("/", createSellerApplication);
buyerSellerApplicationRouter.get("/me", getMySellerApplication);

// ---- Admin ----
adminSellerApplicationRouter.use(requireAuth());
adminSellerApplicationRouter.use(requireRole("admin"));
adminSellerApplicationRouter.get("/", listSellerApplications);
adminSellerApplicationRouter.patch("/:applicationId/approve", approveSellerApplication);
adminSellerApplicationRouter.patch("/:applicationId/reject", rejectSellerApplication);
