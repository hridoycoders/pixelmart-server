// Admin management routes for PixelMart.
// All routers are admin-only (verified Better Auth session + admin role).

import { Router } from "express";
import {
  listUsers,
  getUser,
  blockUser,
  unblockUser,
  updateUserRole,
  listPayments,
  getAdminStats,
} from "../controllers/adminManagement.controller.js";
import { requireAuth, requireRole, requireNotBlocked } from "../middleware/auth.mjs";

function adminGuards(router) {
  router.use(requireAuth());
  router.use(requireRole("admin"));
  // Blocked admins must not perform privileged actions.
  router.use(requireNotBlocked());
  return router;
}

export const adminUserRouter = adminGuards(Router());
adminUserRouter.get("/", listUsers);
adminUserRouter.get("/:id", getUser);
adminUserRouter.patch("/:id/block", blockUser);
adminUserRouter.patch("/:id/unblock", unblockUser);
adminUserRouter.patch("/:id/role", updateUserRole);

export const adminPaymentRouter = adminGuards(Router());
adminPaymentRouter.get("/", listPayments);

export const adminStatsRouter = adminGuards(Router());
adminStatsRouter.get("/", getAdminStats);
