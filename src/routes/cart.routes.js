// Cart routes for PixelMart.
// Buyer: manage own cart items.
// All routes require authentication and buyer role protection.

import { Router } from "express";
import {
  getBuyerCart,
  addCartItem,
  updateCartItem,
  removeCartItem,
  clearCart,
} from "../controllers/cart.controller.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";

export const buyerCartRouter = Router();

// All cart routes require authentication, buyer role, and not blocked
buyerCartRouter.use(requireAuth());
buyerCartRouter.use(requireRole("buyer"));
buyerCartRouter.use(requireNotBlocked());

/** GET /api/buyer/cart - Return buyer's current cart */
buyerCartRouter.get("/", getBuyerCart);

/** POST /api/buyer/cart/items - Add product to cart */
buyerCartRouter.post("/", addCartItem);

/** PATCH /api/buyer/cart/items/:productId - Update cart item quantity */
buyerCartRouter.patch("/:productId", updateCartItem);

/** DELETE /api/buyer/cart/items/:productId - Remove cart item */
buyerCartRouter.delete("/:productId", removeCartItem);

/** DELETE /api/buyer/cart - Clear entire cart */
buyerCartRouter.delete("/", clearCart);