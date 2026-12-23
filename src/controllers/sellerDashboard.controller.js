// Seller dashboard controller for PixelMart.
// Seller-only sales and earnings statistics, derived exclusively from
// persisted Order data (seller allocations and price snapshots).
//
// Financial rules:
// - A sale counts only when Order.paymentStatus === "completed".
// - Gross sales / commission / net earnings come from the seller's persisted
//   allocation in Order.sellerAllocations - never recalculated from current
//   product prices.
// - Refunded and failed orders are excluded from completed earnings (counted
//   separately for transparency). No refund workflow exists yet.
// - Earnings are NOT a withdrawable balance: no payout system exists.
//
// The seller ID always comes from the verified session (req.user.id);
// client-supplied seller IDs are rejected by the strict query schemas.

import { Order } from "../models/order.model.js";
import { Product } from "../models/product.model.js";
import { Review } from "../models/review.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { parsePage, parseLimit, calculateSkip } from "../utils/pagination.mjs";
import { validateFilterField } from "../utils/safe-queries.mjs";
import {
  sellerDashboardSalesQuerySchema,
  sellerDashboardPerformanceQuerySchema,
} from "../middleware/validation.mjs";

function requireSellerId(req) {
  const sellerId = req.user?.id;
  if (typeof sellerId !== "string" || sellerId.trim() === "") {
    throw new AppError(401, "Authenticated seller is required", "ERR_UNAUTHENTICATED");
  }
  return sellerId;
}

function validationError(zodError) {
  const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
  error.errors = zodError.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  return error;
}

/** $addFields stage exposing the authenticated seller's own allocation. */
function sellerAllocationStage(sellerId) {
  return {
    $addFields: {
      sellerAllocation: {
        $arrayElemAt: [
          {
            $filter: {
              input: { $ifNull: ["$sellerAllocations", []] },
              as: "alloc",
              cond: { $eq: ["$$alloc.sellerId", sellerId] },
            },
          },
          0,
        ],
      },
    },
  };
}

/** Resolve display titles for product IDs (current documents, display only). */
async function getProductTitles(productIds) {
  const unique = [...new Set(productIds.map(String))];
  if (unique.length === 0) return new Map();
  const docs = await Product.find({ _id: { $in: unique } }).select("title").lean();
  return new Map(docs.map((doc) => [String(doc._id), doc.title]));
}

/** Map an order to a safe seller-facing sale row (no buyer identity). */
function mapSaleRow(order, sellerId, titleMap) {
  const sellerItems = (order.items || []).filter((item) => item.seller === sellerId);
  const allocation = (order.sellerAllocations || []).find((a) => a.sellerId === sellerId) || null;

  return {
    orderId: String(order._id),
    createdAt: order.createdAt,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    itemCount: sellerItems.length,
    units: sellerItems.reduce((sum, item) => sum + item.quantity, 0),
    sellerSubtotal: allocation?.sellerSubtotal ?? 0,
    allocatedCommission: allocation?.allocatedCommission ?? 0,
    sellerNetEarning: allocation?.sellerNetEarning ?? 0,
    items: sellerItems.map((item) => ({
      productId: String(item.product),
      title: titleMap.get(String(item.product)) ?? null,
      quantity: item.quantity,
      lineSubtotal: item.lineSubtotal,
    })),
  };
}

// ============================================================
// GET /api/seller/dashboard/overview
// ============================================================

export async function getSellerOverview(req, res) {
  const sellerId = requireSellerId(req);

  const [sales = {}] = await Order.aggregate([
    { $match: { "items.seller": sellerId, paymentStatus: "completed" } },
    sellerAllocationStage(sellerId),
    { $match: { sellerAllocation: { $ne: null } } },
    {
      $group: {
        _id: null,
        completedOrders: { $sum: 1 },
        grossSales: { $sum: "$sellerAllocation.sellerSubtotal" },
        platformCommission: { $sum: "$sellerAllocation.allocatedCommission" },
        netEarnings: { $sum: "$sellerAllocation.sellerNetEarning" },
      },
    },
  ]);

  const productTotals = { totalProducts: 0, approvedProducts: 0, activeApprovedProducts: 0, pendingProducts: 0, rejectedProducts: 0 };
  const productCounts = await Product.aggregate([
    { $match: { seller: sellerId } },
    {
      $group: {
        _id: "$approvalStatus",
        count: { $sum: 1 },
        active: { $sum: { $cond: ["$active", 1, 0] } },
      },
    },
  ]);
  for (const row of productCounts) {
    productTotals.totalProducts += row.count;
    if (row._id === "approved") {
      productTotals.approvedProducts = row.count;
      productTotals.activeApprovedProducts = row.active;
    }
    if (row._id === "pending") productTotals.pendingProducts = row.count;
    if (row._id === "rejected") productTotals.rejectedProducts = row.count;
  }

  const recentOrders = await Order.find({ "items.seller": sellerId, paymentStatus: "completed" })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();
  const recentTitles = await getProductTitles(
    recentOrders.flatMap((order) => (order.items || []).filter((i) => i.seller === sellerId).map((i) => i.product))
  );

  return success(
    res,
    200,
    {
      overview: {
        completedOrders: sales.completedOrders ?? 0,
        grossSales: sales.grossSales ?? 0,
        platformCommission: sales.platformCommission ?? 0,
        netEarnings: sales.netEarnings ?? 0,
        ...productTotals,
        recentSales: recentOrders.map((order) => mapSaleRow(order, sellerId, recentTitles)),
      },
    },
    null,
    "Seller overview retrieved"
  );
}

// ============================================================
// GET /api/seller/dashboard/sales?page&limit&paymentStatus&orderStatus&from&to
// ============================================================

export async function getSellerSales(req, res) {
  const sellerId = requireSellerId(req);

  const parsed = sellerDashboardSalesQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = { "items.seller": sellerId };
  if (parsed.data.paymentStatus) filter.paymentStatus = parsed.data.paymentStatus;
  if (parsed.data.orderStatus) filter.orderStatus = parsed.data.orderStatus;
  if (parsed.data.from || parsed.data.to) {
    filter.createdAt = {};
    if (parsed.data.from) filter.createdAt.$gte = parsed.data.from;
    if (parsed.data.to) filter.createdAt.$lte = parsed.data.to;
  }

  const [total, orders] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const titleMap = await getProductTitles(
    orders.flatMap((order) => (order.items || []).filter((i) => i.seller === sellerId).map((i) => i.product))
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    { sales: orders.map((order) => mapSaleRow(order, sellerId, titleMap)) },
    {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
    "Seller sales retrieved"
  );
}

// ============================================================
// GET /api/seller/dashboard/earnings
// ============================================================

export async function getSellerEarnings(req, res) {
  const sellerId = requireSellerId(req);

  const [completed = {}] = await Order.aggregate([
    { $match: { "items.seller": sellerId, paymentStatus: "completed" } },
    sellerAllocationStage(sellerId),
    { $match: { sellerAllocation: { $ne: null } } },
    {
      $group: {
        _id: null,
        completedOrders: { $sum: 1 },
        grossSales: { $sum: "$sellerAllocation.sellerSubtotal" },
        platformCommission: { $sum: "$sellerAllocation.allocatedCommission" },
        netEarnings: { $sum: "$sellerAllocation.sellerNetEarning" },
      },
    },
  ]);

  // Pending payment: not earnings - reported separately and clearly labeled.
  const [pending = {}] = await Order.aggregate([
    { $match: { "items.seller": sellerId, paymentStatus: "pending" } },
    sellerAllocationStage(sellerId),
    { $match: { sellerAllocation: { $ne: null } } },
    {
      $group: {
        _id: null,
        pendingOrders: { $sum: 1 },
        pendingGrossSales: { $sum: "$sellerAllocation.sellerSubtotal" },
        pendingNetEarnings: { $sum: "$sellerAllocation.sellerNetEarning" },
      },
    },
  ]);

  const [refundedOrders, failedOrders] = await Promise.all([
    Order.countDocuments({ "items.seller": sellerId, paymentStatus: "refunded" }),
    Order.countDocuments({ "items.seller": sellerId, paymentStatus: "failed" }),
  ]);

  // Monthly series from persisted completed orders (grouped by month).
  const monthly = await Order.aggregate([
    { $match: { "items.seller": sellerId, paymentStatus: "completed" } },
    sellerAllocationStage(sellerId),
    { $match: { sellerAllocation: { $ne: null } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
        orders: { $sum: 1 },
        grossSales: { $sum: "$sellerAllocation.sellerSubtotal" },
        platformCommission: { $sum: "$sellerAllocation.allocatedCommission" },
        netEarnings: { $sum: "$sellerAllocation.sellerNetEarning" },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return success(
    res,
    200,
    {
      earnings: {
        completedOrders: completed.completedOrders ?? 0,
        grossSales: completed.grossSales ?? 0,
        platformCommission: completed.platformCommission ?? 0,
        netEarnings: completed.netEarnings ?? 0,
        pendingOrders: pending.pendingOrders ?? 0,
        pendingGrossSales: pending.pendingGrossSales ?? 0,
        pendingNetEarnings: pending.pendingNetEarnings ?? 0,
        refundedOrders,
        failedOrders,
        monthly: monthly.map((row) => ({
          month: row._id,
          orders: row.orders,
          grossSales: row.grossSales,
          platformCommission: row.platformCommission,
          netEarnings: row.netEarnings,
        })),
        // NOTE: netEarnings is a historical total, NOT a withdrawable balance.
        isWithdrawable: false,
      },
    },
    null,
    "Seller earnings retrieved"
  );
}

// ============================================================
// GET /api/seller/dashboard/reviews?page&limit&moderationStatus
// Reviews left on this seller's products.
// ============================================================

export async function getSellerReviews(req, res) {
  const sellerId = requireSellerId(req);

  const page = parsePage(req.query?.page);
  const limit = parseLimit(req.query?.limit);
  const skip = calculateSkip(page, limit);

  const moderationStatus = req.query?.moderationStatus;
  const filter = {};
  if (moderationStatus !== undefined && moderationStatus !== "") {
    try {
      validateFilterField(moderationStatus, ["pending", "approved", "rejected"]);
      filter.moderationStatus = moderationStatus;
    } catch {
      throw new AppError(400, "Invalid moderation status filter", "ERR_INVALID_FILTER");
    }
  }

  const sellerProducts = await Product.find({ seller: sellerId }).select("_id title").lean();
  const productMap = new Map(sellerProducts.map((product) => [String(product._id), product.title]));
  filter.product = { $in: sellerProducts.map((product) => product._id) };

  const [total, reviews] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      reviews: reviews.map((review) => ({
        id: String(review._id),
        productId: String(review.product),
        productTitle: productMap.get(String(review.product)) ?? null,
        rating: review.rating,
        content: review.content,
        moderationStatus: review.moderationStatus,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
        // Buyer identity is not exposed to the seller.
      })),
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Seller reviews retrieved"
  );
}


// ============================================================
// GET /api/seller/dashboard/products/performance?page&limit
// ============================================================

export async function getSellerProductPerformance(req, res) {
  const sellerId = requireSellerId(req);

  const parsed = sellerDashboardPerformanceQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const matchStages = [
    { $match: { "items.seller": sellerId, paymentStatus: "completed" } },
    { $unwind: "$items" },
    { $match: { "items.seller": sellerId } },
  ];

  const rows = await Order.aggregate([
    ...matchStages,
    {
      $group: {
        _id: "$items.product",
        unitsSold: { $sum: "$items.quantity" },
        grossSales: { $sum: "$items.lineSubtotal" },
        ordersContaining: { $sum: 1 },
      },
    },
    { $sort: { grossSales: -1, _id: 1 } },
    { $skip: skip },
    { $limit: limit },
  ]);

  const distinct = await Order.aggregate([
    ...matchStages,
    { $group: { _id: "$items.product" } },
    { $count: "total" },
  ]);
  const total = distinct[0]?.total ?? 0;

  const productDocs = await Product.find({ _id: { $in: rows.map((row) => row._id) } })
    .select("title approvalStatus active fileType")
    .lean();
  const productMap = new Map(productDocs.map((doc) => [String(doc._id), doc]));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      products: rows.map((row) => {
        const product = productMap.get(String(row._id));
        return {
          productId: String(row._id),
          title: product?.title ?? null,
          approvalStatus: product?.approvalStatus ?? null,
          active: product?.active ?? null,
          unitsSold: row.unitsSold,
          grossSales: row.grossSales,
          ordersContaining: row.ordersContaining,
          // Per-product commission is NOT persisted (allocation is per seller
          // per order), so it is deliberately not reported here.
        };
      }),
    },
    {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
    "Seller product performance retrieved"
  );
}
