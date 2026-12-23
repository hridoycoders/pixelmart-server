// Review controller for PixelMart.
// Verified buyer reviews with admin moderation.
//
// Rules:
// - Buyer identity comes only from the verified session.
// - A review requires a completed, paid order containing the product.
// - One review per buyer per product (also enforced by a unique index).
// - New/edited reviews return to "pending" moderation; only "approved"
//   reviews are public.
// - Product average rating / count are computed from approved reviews; the
//   Product schema has no rating fields, so nothing is stored inconsistently.

import mongoose from "mongoose";
import { Review } from "../models/review.model.js";
import { Product } from "../models/product.model.js";
import { Order } from "../models/order.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { getNativeDb } from "../config/database.js";
import { parsePage, parseLimit, calculateSkip } from "../utils/pagination.mjs";
import {
  createReviewSchema,
  updateReviewSchema,
  moderateReviewSchema,
  reviewListQuerySchema,
  adminReviewQuerySchema,
} from "../middleware/validation.mjs";

function requireBuyerId(req) {
  const buyerId = req.user?.id;
  if (typeof buyerId !== "string" || buyerId.trim() === "") {
    throw new AppError(401, "Authenticated buyer is required", "ERR_UNAUTHENTICATED");
  }
  return buyerId;
}

function validationError(zodError) {
  const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
  error.errors = zodError.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  return error;
}

/** Privacy-conscious public author label: first name + last initial. */
function displayName(fullName) {
  if (typeof fullName !== "string" || fullName.trim() === "") return "Verified Buyer";
  const parts = fullName.trim().split(/\s+/);
  const first = parts[0];
  if (parts.length === 1) return first;
  return `${first} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Resolve display names for Better Auth user IDs.
 * Better Auth stores users with `_id` as ObjectId and no `id` field.
 */
async function getAuthorNames(buyerIds) {
  const db = getNativeDb();
  const unique = [...new Set(buyerIds)];
  if (!db || unique.length === 0) return new Map();

  const objectIds = unique.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
  const users = await db
    .collection("users")
    .find({ _id: { $in: objectIds } })
    .project({ _id: 1, name: 1 })
    .toArray();

  return new Map(users.map((user) => [String(user._id), user.name]));
}

function mapOwnReview(review) {
  return {
    id: String(review._id),
    productId: String(review.product),
    rating: review.rating,
    content: review.content,
    moderationStatus: review.moderationStatus,
    verifiedPurchase: review.verifiedPurchase,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

// ============================================================
// POST /api/buyer/reviews
// ============================================================

export async function createBuyerReview(req, res) {
  const buyerId = requireBuyerId(req);

  const parsed = createReviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const { productId, rating, content } = parsed.data;

  const product = await Product.findById(productId).select("_id active approvalStatus").lean();
  if (!product) {
    throw new AppError(404, "Product not found", "ERR_PRODUCT_NOT_FOUND");
  }

  // Verified purchase: a completed (paid) order containing the product.
  const purchased = await Order.exists({
    buyer: buyerId,
    paymentStatus: "completed",
    "items.product": productId,
  });
  if (!purchased) {
    throw new AppError(403, "A completed purchase of this product is required to review it", "ERR_PURCHASE_REQUIRED");
  }

  const existing = await Review.findOne({ product: productId, buyer: buyerId }).lean();
  if (existing) {
    throw new AppError(409, "You have already reviewed this product", "ERR_REVIEW_EXISTS");
  }

  let review;
  try {
    review = await Review.create({
      product: productId,
      buyer: buyerId,
      rating,
      content,
      moderationStatus: "pending",
      verifiedPurchase: true,
    });
  } catch (error) {
    // Unique (product, buyer) index also protects against concurrent duplicates.
    if (error?.code === 11000) {
      throw new AppError(409, "You have already reviewed this product", "ERR_REVIEW_EXISTS");
    }
    throw error;
  }

  return success(res, 201, { review: mapOwnReview(review) }, null, "Review submitted for moderation");
}

// ============================================================
// GET /api/products/:productId/reviews   (public)
// ============================================================

export async function listProductReviews(req, res) {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new AppError(400, "Invalid product ID", "ERR_INVALID_PRODUCT_ID");
  }

  const parsed = reviewListQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);
  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const product = await Product.findById(productId).select("_id").lean();
  if (!product) {
    throw new AppError(404, "Product not found", "ERR_PRODUCT_NOT_FOUND");
  }

  const filter = { product: productId, moderationStatus: "approved" };
  const [total, reviews, aggregate] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Review.aggregate([
      { $match: { product: new mongoose.Types.ObjectId(productId), moderationStatus: "approved" } },
      { $group: { _id: null, averageRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
    ]),
  ]);

  const names = await getAuthorNames(reviews.map((review) => review.buyer));
  const summary = aggregate[0] ?? null;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      reviews: reviews.map((review) => ({
        id: String(review._id),
        rating: review.rating,
        content: review.content,
        author: displayName(names.get(review.buyer)),
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
        // Boolean only - never exposes the buyer ID.
        isMine: Boolean(req.user?.id) && review.buyer === req.user.id,
      })),
      summary: {
        averageRating: summary ? Math.round(summary.averageRating * 10) / 10 : 0,
        reviewCount: summary?.reviewCount ?? 0,
      },
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Product reviews retrieved"
  );
}

// ============================================================
// GET /api/buyer/reviews
// The authenticated buyer's own reviews (all moderation states).
// ============================================================

export async function listMyReviews(req, res) {
  const buyerId = requireBuyerId(req);

  const parsed = reviewListQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);
  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = { buyer: buyerId };
  const [total, reviews] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const productDocs = await Product.find({ _id: { $in: reviews.map((review) => review.product) } })
    .select("title")
    .lean();
  const productTitles = new Map(productDocs.map((doc) => [String(doc._id), doc.title]));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      reviews: reviews.map((review) => ({
        id: String(review._id),
        productId: String(review.product),
        productTitle: productTitles.get(String(review.product)) ?? null,
        rating: review.rating,
        content: review.content,
        moderationStatus: review.moderationStatus,
        createdAt: review.createdAt,
      })),
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Your reviews retrieved"
  );
}

// ============================================================
// PATCH /api/buyer/reviews/:reviewId
// ============================================================

export async function updateBuyerReview(req, res) {
  const buyerId = requireBuyerId(req);
  const { reviewId } = req.params;

  if (!mongoose.isValidObjectId(reviewId)) {
    throw new AppError(400, "Invalid review ID", "ERR_INVALID_REVIEW_ID");
  }

  const parsed = updateReviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError(404, "Review not found", "ERR_REVIEW_NOT_FOUND");
  }
  if (review.buyer !== buyerId) {
    throw new AppError(403, "You can only update your own review", "ERR_REVIEW_FORBIDDEN");
  }

  // Use the parsed values only - buyer/product can never be changed.
  if (parsed.data.rating !== undefined) review.rating = parsed.data.rating;
  if (parsed.data.content !== undefined) review.content = parsed.data.content;
  // Edited reviews require re-moderation.
  review.moderationStatus = "pending";
  await review.save();

  return success(res, 200, { review: mapOwnReview(review) }, null, "Review updated and sent for moderation");
}

// ============================================================
// DELETE /api/buyer/reviews/:reviewId
// ============================================================

export async function deleteBuyerReview(req, res) {
  const buyerId = requireBuyerId(req);
  const { reviewId } = req.params;

  if (!mongoose.isValidObjectId(reviewId)) {
    throw new AppError(400, "Invalid review ID", "ERR_INVALID_REVIEW_ID");
  }

  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError(404, "Review not found", "ERR_REVIEW_NOT_FOUND");
  }
  if (review.buyer !== buyerId) {
    throw new AppError(403, "You can only delete your own review", "ERR_REVIEW_FORBIDDEN");
  }

  await Review.deleteOne({ _id: review._id });
  return success(res, 200, { reviewId: String(review._id) }, null, "Review deleted");
}

// ============================================================
// GET /api/admin/reviews
// ============================================================

export async function listAdminReviews(req, res) {
  const parsed = adminReviewQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = {};
  if (parsed.data.moderationStatus) filter.moderationStatus = parsed.data.moderationStatus;
  if (parsed.data.productId) filter.product = parsed.data.productId;

  const [total, reviews] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const productDocs = await Product.find({ _id: { $in: reviews.map((review) => review.product) } })
    .select("title")
    .lean();
  const productTitles = new Map(productDocs.map((doc) => [String(doc._id), doc.title]));
  const names = await getAuthorNames(reviews.map((review) => review.buyer));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      reviews: reviews.map((review) => ({
        id: String(review._id),
        productId: String(review.product),
        productTitle: productTitles.get(String(review.product)) ?? null,
        author: displayName(names.get(review.buyer)),
        rating: review.rating,
        content: review.content,
        moderationStatus: review.moderationStatus,
        moderationReason: review.moderationReason ?? null,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
      })),
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Admin review listing retrieved"
  );
}

// ============================================================
// PATCH /api/admin/reviews/:reviewId/moderate
// ============================================================

export async function moderateAdminReview(req, res) {
  const { reviewId } = req.params;

  if (!mongoose.isValidObjectId(reviewId)) {
    throw new AppError(400, "Invalid review ID", "ERR_INVALID_REVIEW_ID");
  }

  const parsed = moderateReviewSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  // approve -> approved, reject -> rejected, hide -> pending (not public)
  // The moderation reason is mandatory for rejection/hiding (Zod) and is
  // persisted with the moderator and timestamp for auditability.
  const updated = await Review.findByIdAndUpdate(
    reviewId,
    {
      $set: {
        moderationStatus: parsed.data.moderationStatus,
        moderationReason: parsed.data.reason ?? null,
        moderatedBy: req.user?.id ?? null,
        moderatedAt: new Date(),
      },
    },
    { new: true }
  ).lean();

  if (!updated) {
    throw new AppError(404, "Review not found", "ERR_REVIEW_NOT_FOUND");
  }

  return success(
    res,
    200,
    {
      review: {
        id: String(updated._id),
        moderationStatus: updated.moderationStatus,
        moderationReason: updated.moderationReason ?? null,
        moderatedAt: updated.moderatedAt ?? null,
      },
    },
    null,
    "Review moderation updated"
  );
}
