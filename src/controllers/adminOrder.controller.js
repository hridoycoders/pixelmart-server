// Admin order controller for PixelMart.
// Handles admin order inspection and status management.

import { Order } from "../models/order.model.js";
import { AppError } from "../utils/AppError.js";
import { requireAuth } from "../middleware/auth.mjs";
import { requireRole } from "../middleware/auth.mjs";
import { requireNotBlocked } from "../middleware/auth.mjs";
import { validateFilterField } from "../utils/safe-queries.mjs";

// Valid order status transitions
const VALID_ORDER_STATUS_TRANSITIONS = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: [], // terminal state
  cancelled: [], // terminal state
};

// Allowed status strings (whitelist)
const VALID_ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"];
const VALID_PAYMENT_STATUSES = ["pending", "completed", "failed", "refunded"];

/**
 * GET /api/admin/orders/:id
 * Admin retrieves full order details.
 * Only admin role can access.
 * Never exposes private S3 keys or sensitive buyer data beyond what's needed.
 */
export async function getAdminOrder(req, res) {
  const orderId = req.params.id;

  let order;
  try {
    order = await Order.findById(orderId).lean();
  } catch (error) {
    throw new AppError(400, "Invalid order ID format");
  }

  if (!order) {
    throw new AppError(404, "Order not found");
  }

  // Admin can inspect any order - no ownership check needed
  // Admin role is already validated by requireRole("admin") middleware

  res.json({
    success: true,
    message: "Admin order details retrieved",
    data: {
      order: {
        id: order._id,
        buyer: order.buyer,
        items: order.items.map(item => ({
          productId: item.product,
          seller: item.seller,
          quantity: item.quantity,
          priceSnap: item.priceSnap, // Immutable price snapshot
          lineSubtotal: item.lineSubtotal,
        })),
        subtotal: order.subtotal,
        platformCommission: order.platformCommission,
        total: order.total,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        sellerAllocations: order.sellerAllocations,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      },
    },
  });
}

/**
 * PATCH /api/admin/orders/:id/status
 * Admin updates order status with legitimate transition.
 * Validates status transition is allowed.
 * Never marks order paid without payment verification.
 * Never modifies price snapshots or commission allocations.
 */
export async function updateAdminOrderStatus(req, res) {
  const orderId = req.params.id;
  const { orderStatus } = req.body;

  // Validate orderStatus is a valid value
  if (!orderStatus || !VALID_ORDER_STATUSES.includes(orderStatus)) {
    throw new AppError(400, "Invalid order status. Allowed: " + VALID_ORDER_STATUSES.join(", "));
  }

  let order;
  try {
    order = await Order.findById(orderId);
  } catch (error) {
    throw new AppError(400, "Invalid order ID format");
  }

  if (!order) {
    throw new AppError(404, "Order not found");
  }

  // Validate the status transition is legitimate
  const currentStatus = order.orderStatus;
  const allowedTransitions = VALID_ORDER_STATUS_TRANSITIONS[currentStatus] || [];

  if (!allowedTransitions.includes(orderStatus)) {
    throw new AppError(400, `Invalid status transition from "${currentStatus}" to "${orderStatus}"`);
  }

  // Rule: Never mark an order paid without verified payment evidence
  // We only modify orderStatus, not paymentStatus, unless there's payment evidence
  // The paymentStatus field should not be changed via this endpoint
  // If transitioning to "delivered", we could optionally set paymentStatus to "completed"
  // but only if it's already not "completed" or "failed"

  // Update only the orderStatus, leaving paymentStatus and all financial data intact
  try {
    order.orderStatus = orderStatus;
    await order.save();
  } catch (error) {
    throw new AppError(500, "Failed to update order status: " + error.message);
  }

  res.json({
    success: true,
    message: "Order status updated successfully",
    data: {
      order: {
        id: order._id,
        buyer: order.buyer,
        subtotal: order.subtotal,
        platformCommission: order.platformCommission,
        total: order.total,
        paymentStatus: order.paymentStatus, // Unchanged
        orderStatus: order.orderStatus,
        sellerAllocations: order.sellerAllocations, // Unchanged
        updatedAt: order.updatedAt,
      },
    },
  });
}

/**
 * GET /api/admin/orders
 * Admin lists all orders with pagination and status filtering.
 */
export async function listAdminOrders(req, res) {
  const page = 1; // Default, could add query param parsing
  const limit = 10;
  const skip = (page - 1) * limit;

  // Build filter: support status filtering
  const filter = {};
  if (req.query.status) {
    try {
      validateFilterField(req.query.status, VALID_ORDER_STATUSES);
      filter.orderStatus = req.query.status;
    } catch (e) {
      // Invalid status filter - proceed without it
    }
  }

  // Count total for metadata
  let total;
  try {
    total = await Order.countDocuments(filter).lean();
  } catch (error) {
    throw new AppError(500, "Database error counting orders");
  }

  // Build safe sort
  let sort = { createdAt: -1 };
  const sortBy = req.query.sortBy || "createdAt";
  const sortOrder = req.query.sortOrder || "desc";

  try {
    // Use safe query validation
    // We'll accept common sort fields
    const allowedSort = ["createdAt", "subtotal", "total", "orderStatus"];
    if (allowedSort.includes(sortBy)) {
      sort = { [sortBy]: sortOrder === "asc" ? 1 : -1 };
    }
  } catch (e) {
    sort = { createdAt: -1 };
  }

  const orders = await Order.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .lean();

  res.json({
    success: true,
    message: "Admin order listing retrieved",
    data: {
      orders: orders.map(order => ({
        id: order._id,
        buyer: order.buyer,
        subtotal: order.subtotal,
        platformCommission: order.platformCommission,
        total: order.total,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        sellerAllocations: order.sellerAllocations,
        createdAt: order.createdAt,
      })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}