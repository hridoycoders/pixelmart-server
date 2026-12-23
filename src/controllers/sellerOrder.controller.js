// Seller order controller for PixelMart.
// Handles seller order listing and order detail retrieval.

import { Order } from "../models/order.model.js";
import { ApiError } from "../utils/AppError.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";

// ============================================================
// LIST SELLER ORDERS
// GET /api/seller/orders
// Rules:
// - Authenticated, approved, unblocked Seller.
// - Return only order items belonging to the current Seller.
// - Support pagination and safe status filtering.
// ============================================================

export function listSellerOrders(req, res) {
  const sellerId = req.user.id;

  // Validate query parameters for status filtering
  let queryResult;
  try {
    // Simple query validation - status filter
    const status = req.query.status;
    if (status) {
      validateFilterField(status, ["pending", "confirmed", "shipped", "delivered", "cancelled"]);
    }
  } catch (error) {
    // Invalid status filter - proceed without it
  }

  // Build filter: only this seller's order items
  // We need to find orders where any item's seller matches
  const filter = { "items.seller": sellerId };

  // Count total for metadata
  let total;
  try {
    total = await Order.countDocuments(filter).lean();
  } catch (error) {
    throw new ApiError(500, "Database error counting seller orders");
  }

  // Build safe sort
  let sort = { "items.createdAt": -1 }; // default newest first (note: createdAt is on order, items don't have createdAt directly)
  const sortBy = req.query.sortBy || "createdAt";
  const sortOrder = req.query.sortOrder || "desc";

  // We sort by order-level createdAt
  try {
    validateSortField(sortBy, ["price", "createdAt", "title"]);
    validateSortDirection(sortOrder);
    sort = { [sortBy]: sortOrder === "asc" ? 1 : -1 };
  } catch (e) {
    sort = { createdAt: -1 };
  }

  const orders = await Order.find(filter)
    .sort(sort)
    .lean();

  // Filter items to only include this seller's items and build response
  const filteredOrders = orders.map(order => {
    const sellerItems = order.items.filter(item => item.seller === sellerId);

    return {
      id: order._id,
      buyer: order.buyer,
      subtotal: order.subtotal,
      platformCommission: order.platformCommission,
      total: order.total,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      sellerAllocations: order.sellerAllocations,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      // Only include this seller's items
      sellerItems: sellerItems.map(item => ({
        productId: item.product,
        productTitle: item.productTitle || "Unknown",
        quantity: item.quantity,
        priceSnap: item.priceSnap,
        lineSubtotal: item.lineSubtotal,
      })),
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / 12));

  res.json({
    success: true,
    message: "Seller order listing retrieved",
    data: {
      orders: filteredOrders,
      page: 1,
      limit: 12,
      total,
      totalPages,
      hasNextPage: false,
      hasPrevPage: false,
    },
  });
}

// ============================================================
// GET SELLER ORDER DETAILS
// GET /api/seller/orders/:id
// Return only the current seller's relevant order items and permitted information.
// ============================================================

export function getSellerOrder(req, res) {
  const sellerId = req.user.id;
  const orderId = req.params.id;

  let order;
  try {
    order = await Order.findById(orderId).lean();
  } catch (error) {
    throw new ApiError(400, "Invalid order ID format");
  }

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  // Rule: Only the current seller can access - check if any item belongs to this seller
  const hasSellerItems = order.items.some(item => item.seller === sellerId);

  if (!hasSellerItems) {
    throw new ApiError(403, "Access denied: this order does not contain your items");
  }

  // Return only the current seller's relevant order items and permitted information
  const sellerItems = order.items.filter(item => item.seller === sellerId);

  res.json({
    success: true,
    message: "Seller order details retrieved",
    data: {
      order: {
        id: order._id,
        buyer: order.buyer,
        subtotal: order.subtotal,
        platformCommission: order.platformCommission,
        total: order.total,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        sellerAllocations: order.sellerAllocations,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        items: sellerItems.map(item => ({
          productId: item.product,
          productTitle: item.productTitle || "Unknown",
          quantity: item.quantity,
          priceSnap: item.priceSnap,
          lineSubtotal: item.lineSubtotal,
        })),
      },
    },
  });
}