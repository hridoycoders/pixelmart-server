// Express application setup and configuration for PixelMart.
// Provides authenticated and authorized route handling via Better Auth.

import express from "express";
import cors from "cors";
import helmet from "helmet";
import {
  requireAuth,
  requireNotBlocked,
  requireRole,
  requireOwnership,
} from "./middleware/auth.mjs";
import { toNodeHandler } from "better-auth/node";
import { env } from "./config/env.js";
import { healthRouter } from "./routes/health.routes.js";
import {
  sellerProductRouter,
  publicProductRouter,
  adminProductRouter,
} from "./routes/product.routes.js";
import { buyerCartRouter } from "./routes/cart.routes.js";
import { buyerOrderRouter } from "./routes/buyerOrder.routes.js";
import { buyerPaymentRouter } from "./routes/payment.routes.js";
import { paymentCallbackRouter } from "./routes/paymentCallback.routes.js";
import { sellerOrderRouter } from "./routes/sellerOrder.routes.js";
import { adminOrderRouter } from "./routes/adminOrder.routes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

/**
 * Creates and configures an Express application with Better Auth integration.
 * Authentication middleware is applied per-router, not globally, so public routes
 * remain accessible without sessions.
 *
 * @returns {import('express').Express} - Configured Express application
 */
export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: [...env.clientOrigins],
      credentials: true,
    }),
  );

  // ---- Request Body Parsing ----
  app.use(express.json({ limit: "1mb" }));

  // ---- Public Routes (no authentication required) ----
  // Health check - always public, no auth middleware mounted
  app.use("/api/health", healthRouter);

  // ---- Public Product Routes ----
  // Approved products browse - no auth required
  app.use("/api/products", publicProductRouter);

  // ---- Payment Gateway Callbacks (public - called by the gateway/browser) ----
  // No session or role middleware: trust is established only via server-side
  // Order Validation inside the handlers. Paths match env.sslcommerz URLs.
  app.use("/api/payment", paymentCallbackRouter);

  // Better Auth routes - registration, login, password reset, etc.
  // These are provided by Better Auth and handle the full auth flow.
  // Mounted at /api/auth - these do NOT require prior authentication.
  // The actual Better Auth instance is created in server.js and mounted
  // via global.betterAuthInstance after database connection.
  // For now, mount a placeholder that allows the routes to be defined.
  app.all("/api/auth/{*splat}", (_req, res) => {
    res.status(501).json({
      success: false,
      error: "Better Auth not yet initialized - see server startup",
    });
  });

  // ---- Buyer Routes ----
  const buyerRouter = express.Router();
  // requireAuth is applied here - routes within this router need auth
  buyerRouter.use(requireAuth());
  buyerRouter.get("/profile", (req, res) => {
    res.json({
      success: true,
      data: {
        user: req.user,
        message: "Buyer profile retrieved successfully",
      },
    });
  });
  buyerRouter.get("/products", (req, res) => {
    // No extra auth check needed - just check req.user is set by requireAuth
    res.json({
      success: true,
      data: {
        message: "Product listing retrieved (buyer access)",
      },
    });
  });
  buyerRouter.put("/profile", requireRole("buyer"), (req, res) => {
    // Only buyers can update their profile
    res.json({
      success: true,
      data: {
        user: req.user,
        update: req.body,
        message: "Buyer profile updated successfully",
      },
    });
  });
  app.use("/api/buyer", buyerRouter);

  // ---- Buyer Cart Routes ----
  // All cart routes are mounted under /api/buyer/cart
  // Require authentication, buyer role, and not-blocked status
  app.use("/api/buyer/cart", buyerCartRouter);

  // ---- Buyer Order Routes ----
  // All order routes are mounted under /api/buyer/orders
  // Require authentication, buyer role, and not-blocked status
  app.use("/api/buyer/orders", buyerOrderRouter);

  // ---- Buyer Payment Routes ----
  // Mounted under /api/buyer/payments (initiation only in this phase)
  // Require authentication, buyer role, and not-blocked status
  app.use("/api/buyer/payments", buyerPaymentRouter);

  // ---- Seller Routes ----
  const sellerRouter = express.Router();
  sellerRouter.use(requireAuth());
  sellerRouter.use(requireNotBlocked()); // Blocked sellers cannot access
  sellerRouter.get("/profile", (req, res) => {
    res.json({
      success: true,
      data: {
        user: req.user,
        message: "Seller profile retrieved successfully",
      },
    });
  });
  sellerRouter.put("/profile", requireRole("seller"), (req, res) => {
    // Only sellers can update their profile
    res.json({
      success: true,
      data: {
        user: req.user,
        update: req.body,
        message: "Seller profile updated successfully",
      },
    });
  });
  app.use("/api/seller", sellerRouter);

  // ---- Seller Product Routes ----
  // All seller product routes are mounted under /api/seller/products
  app.use("/api/seller/products", sellerProductRouter);

  // ---- Seller Order Routes ----
  // All seller order routes are mounted under /api/seller/orders
  // Require authentication, seller role, and not-blocked status
  app.use("/api/seller/orders", sellerOrderRouter);

  // ---- Admin Product Routes ----
  // Admin product management - admin only
  app.use("/api/admin/products", adminProductRouter);

  // ---- Admin Order Routes ----
  // All admin order routes are mounted under /api/admin/orders
  // Require authentication, admin role, and not-blocked status
  app.use("/api/admin/orders", adminOrderRouter);

  // ---- Admin Routes ----
  const adminRouter = express.Router();
  adminRouter.use(requireAuth());
  adminRouter.use(requireRole("admin"));
  adminRouter.get("/stats", (req, res) => {
    res.json({
      success: true,
      data: {
        message: "Admin statistics retrieved",
        user: req.user,
      },
    });
  });
  adminRouter.get("/users", requireRole("admin"), (req, res) => {
    // Only admins can list users
    res.json({
      success: true,
      data: {
        message: "Admin user list retrieved",
        user: req.user,
      },
    });
  });
  app.use("/api/admin", adminRouter);

  // ---- Ownership-Protected Routes ----
  const protectedRouter = express.Router();
  protectedRouter.use(requireAuth());
  protectedRouter.get("/resource/:resourceId", requireOwnership({ model: "product" }), (req, res) => {
    res.json({
      success: true,
      data: {
        resource: req.verifiedResource,
        message: "Resource retrieved successfully with ownership verification",
      },
    });
  });
  app.use("/api/protected", protectedRouter);

  // ---- Global Error Handlers (must be last) ----
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

// Export the toNodeHandler import for use in server.js
export { toNodeHandler };