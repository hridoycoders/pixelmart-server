// Cart controller for PixelMart.
// Handles buyer cart operations: get, add, update, remove, clear.
// Cart is per-buyer, stored in its own MongoDB collection.
// No seventh primary collection — cart is an operational support collection.

import { Cart } from "../models/cart.model.js";
import { Product } from "../models/product.model.js";
import { AppError } from "../utils/AppError.js";
import { parsePage, parseLimit, calculateSkip, buildMetadata, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } from "../utils/pagination.mjs";
import { SORT_ALLOWLIST, validateSortField, validateSortDirection } from "../utils/safe-queries.mjs";

// ============================================================
// GET BUYER CART
// GET /api/buyer/cart
// Return buyer's current cart items with product details
// ============================================================

export async function getBuyerCart(req, res) {
  const buyerId = req.user.id;

  let cart;
  try {
    cart = await Cart.findOne({ buyer: buyerId }).lean();
  } catch (error) {
    throw new AppError(500, "Database error retrieving cart");
  }

  if (!cart) {
    // Return empty cart for new buyers
    return res.json({
      success: true,
      message: "Cart retrieved (empty)",
      data: {
        items: [],
        count: 0,
        totalValue: 0,
      },
    });
  }

  const items = cart.items.map((item) => ({
    productId: item.product,
    productTitle: item.title,
    productThumbnail: item.thumbnail,
    currentPrice: item.priceSnap, // Cart stores purchase price snapshot
    seller: item.seller,
    quantity: item.quantity,
    lineSubtotal: item.priceSnap * item.quantity,
  }));

  const totalValue = items.reduce((sum, item) => sum + item.lineSubtotal, 0);

  res.json({
    success: true,
    message: "Cart retrieved",
    data: {
      items,
      count: items.length,
      totalValue,
    },
  });
}

// ============================================================
// ADD CART ITEM
// POST /api/buyer/cart/items
// Add a product to the buyer's cart
// ============================================================

export async function addCartItem(req, res) {
  const buyerId = req.user.id;
  const { productId, quantity } = req.body;

  // Validate product ID format
  if (!productId) {
    throw new AppError(400, "Product ID is required");
  }

  // Fetch product from MongoDB and verify it is approved and active
  let product;
  try {
    product = await Product.findById(productId).lean();
  } catch (error) {
    throw new AppError(400, "Invalid product ID format");
  }

  if (!product) {
    throw new AppError(404, "Product not found");
  }

  // Rule: Only approved and active products can be added to cart
  if (product.approvalStatus !== "approved" || !product.active) {
    throw new AppError(400, "Product cannot be added: not approved or active");
  }

  // Rule: Seller cannot purchase their own product
  // (Buyer session user ID vs product seller - enforced at order creation)

  // Get the seller ID from the product
  const sellerId = product.seller;

  // Update or create cart item (no .lean(): the document must be mutable)
  let cart = await Cart.findOne({ buyer: buyerId });

  if (cart) {
    // Check if product already in cart - update quantity instead of duplicate
    const existingItemIndex = cart.items.findIndex(
      (item) => item.product.toString() === productId
    );

    if (existingItemIndex !== -1) {
      // Update quantity of existing item
      cart.items[existingItemIndex].quantity = quantity;
    } else {
      // Add new item to cart
      cart.items.push({
        product: productId,
        seller: sellerId,
        quantity: quantity,
        priceSnap: product.price,
        title: product.title,
        thumbnail: product.thumbnail,
      });
    }

    await cart.save();
  } else {
    // Create new cart
    cart = new Cart({
      buyer: buyerId,
      items: [
        {
          product: productId,
          seller: sellerId,
          quantity: quantity,
          priceSnap: product.price,
          title: product.title,
          thumbnail: product.thumbnail,
        },
      ],
    });

    await cart.save();
  }

  // Return updated cart
  const updatedCart = await Cart.findOne({ buyer: buyerId }).lean();

  const items = updatedCart.items.map((item) => ({
    productId: item.product,
    productTitle: item.title,
    productThumbnail: item.thumbnail,
    currentPrice: item.priceSnap,
    seller: item.seller,
    quantity: item.quantity,
    lineSubtotal: item.priceSnap * item.quantity,
  }));

  const totalValue = items.reduce((sum, item) => sum + item.lineSubtotal, 0);

  res.status(201).json({
    success: true,
    message: "Item added to cart",
    data: {
      items,
      count: items.length,
      totalValue,
    },
  });
}

// ============================================================
// UPDATE CART ITEM
// PATCH /api/buyer/cart/items/:productId
// Update quantity of a cart item
// ============================================================

export async function updateCartItem(req, res) {
  const buyerId = req.user.id;
  const productId = req.params.productId;

  // Validate product ID format
  if (!productId) {
    throw new AppError(400, "Product ID is required");
  }

  let cart;
  try {
    cart = await Cart.findOne({ buyer: buyerId });
  } catch (error) {
    throw new AppError(500, "Database error updating cart");
  }

  if (!cart) {
    throw new AppError(404, "Cart not found");
  }

  // Find the item in the cart
  const existingItemIndex = cart.items.findIndex(
    (item) => item.product.toString() === productId
  );

  if (existingItemIndex === -1) {
    throw new AppError(404, "Product not found in cart");
  }

  // Validate new quantity
  const { quantity } = req.body;
  if (quantity !== undefined && (quantity < 1 || !Number.isInteger(quantity))) {
    throw new AppError(400, "Quantity must be at least 1");
  }

  // Update quantity or remove if quantity is 0
  if (quantity !== undefined) {
    cart.items[existingItemIndex].quantity = quantity;
  } else {
    // Remove item if quantity not provided but item exists
    cart.items.splice(existingItemIndex, 1);
  }

  await cart.save();

  // Return updated cart
  const updatedCart = await Cart.findOne({ buyer: buyerId }).lean();

  const items = updatedCart.items.map((item) => ({
    productId: item.product,
    productTitle: item.title,
    productThumbnail: item.thumbnail,
    currentPrice: item.priceSnap,
    seller: item.seller,
    quantity: item.quantity,
    lineSubtotal: item.priceSnap * item.quantity,
  }));

  const totalValue = items.reduce((sum, item) => sum + item.lineSubtotal, 0);

  res.json({
    success: true,
    message: "Cart item updated",
    data: {
      items,
      count: items.length,
      totalValue,
    },
  });
}

// ============================================================
// REMOVE CART ITEM
// DELETE /api/buyer/cart/items/:productId
// Remove a specific item from the buyer's cart
// ============================================================

export async function removeCartItem(req, res) {
  const buyerId = req.user.id;
  const productId = req.params.productId;

  let cart;
  try {
    cart = await Cart.findOne({ buyer: buyerId });
  } catch (error) {
    throw new AppError(500, "Database error removing cart item");
  }

  if (!cart) {
    throw new AppError(404, "Cart not found");
  }

  // Find the item in the cart
  const existingItemIndex = cart.items.findIndex(
    (item) => item.product.toString() === productId
  );

  if (existingItemIndex === -1) {
    throw new AppError(404, "Product not found in cart");
  }

  // Remove the item
  cart.items.splice(existingItemIndex, 1);
  await cart.save();

  // Return updated cart
  const updatedCart = await Cart.findOne({ buyer: buyerId }).lean();

  const items = updatedCart.items.map((item) => ({
    productId: item.product,
    productTitle: item.title,
    productThumbnail: item.thumbnail,
    currentPrice: item.priceSnap,
    seller: item.seller,
    quantity: item.quantity,
    lineSubtotal: item.priceSnap * item.quantity,
  }));

  const totalValue = items.reduce((sum, item) => sum + item.lineSubtotal, 0);

  res.json({
    success: true,
    message: "Item removed from cart",
    data: {
      items,
      count: items.length,
      totalValue,
    },
  });
}

// ============================================================
// CLEAR CART
// DELETE /api/buyer/cart
// Clear the authenticated buyer's cart
// ============================================================

export async function clearCart(req, res) {
  const buyerId = req.user.id;

  let cart;
  try {
    cart = await Cart.findOneAndDelete({ buyer: buyerId });
  } catch (error) {
    throw new AppError(500, "Database error clearing cart");
  }

  if (!cart) {
    // Cart was already empty or doesn't exist
    return res.json({
      success: true,
      message: "Cart cleared (was already empty)",
      data: {
        items: [],
        count: 0,
        totalValue: 0,
      },
    });
  }

  res.json({
    success: true,
    message: "Cart cleared successfully",
    data: {
      items: [],
      count: 0,
      totalValue: 0,
    },
  });
}