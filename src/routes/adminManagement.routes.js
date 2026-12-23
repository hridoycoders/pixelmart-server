// Admin management routes for PixelMart.
// All routers are admin-only (verified Better Auth session + admin role).

import { Router } from "express";
import {
  listUsers,
  getUser,
  blockUser,
  unblockUser,
  listPayments,
  getAdminStats,
} from "../controllers/adminManagement.controller.js";
import { requireAuth, requireRole } from "../middleware/auth.mjs";

function adminGuards(router) {
  router.use(requireAuth());
  router.use(requireRole("admin"));
  return router;
}

export const adminUserRouter = adminGuards(Router());
adminUserRouter.get("/", listUsers);
adminUserRouter.get("/:id", getUser);
adminUserRouter.patch("/:id/block", blockUser);
adminUserRouter.patch("/:id/unblock", unblockUser);

export const adminPaymentRouter = adminGuards(Router());
adminPaymentRouter.get("/", listPayments);

export const adminStatsRouter = adminGuards(Router());
adminStatsRouter.get("/", getAdminStats);
