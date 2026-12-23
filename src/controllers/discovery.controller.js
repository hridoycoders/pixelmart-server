// Public discovery controller for PixelMart.
// Genuine marketplace data for the homepage - no fabricated content.
//
// - Featured creators: sellers with an APPROVED seller application
//   (store name) and their count of approved+active products.
//   Seller user IDs are never exposed.
// - Recent reviews: APPROVED reviews only, with a privacy-safe author label.

import { SellerApplication } from "../models/sellerApplication.model.js";
import { Product } from "../models/product.model.js";
import { Review } from "../models/review.model.js";
import { success } from "../utils/ResponseHandler.js";

function parseLimit(value, fallback, max) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

/** GET /api/discovery/creators?limit= */
export async function listFeaturedCreators(req, res) {
  const limit = parseLimit(req.query?.limit, 4, 8);

  const creators = await SellerApplication.aggregate([
    { $match: { status: "approved" } },
    {
      $group: {
        _id: "$applicant",
        storeName: { $first: "$storeName" },
        approvedAt: { $max: "$reviewedAt" },
      },
    },
    { $sort: { approvedAt: -1 } },
    { $limit: limit },
  ]);

  if (creators.length === 0) {
    return success(res, 200, { creators: [] }, null, "Featured creators retrieved");
  }

  const productCounts = await Product.aggregate([
    {
      $match: {
        seller: { $in: creators.map((creator) => creator._id) },
        approvalStatus: "approved",
        active: true,
      },
    },
    { $group: { _id: "$seller", productCount: { $sum: 1 } } },
  ]);
  const countMap = new Map(productCounts.map((row) => [row._id, row.productCount]));

  return success(
    res,
    200,
    {
      // Only display data - no applicant user IDs.
      creators: creators.map((creator) => ({
        storeName: creator.storeName,
        productCount: countMap.get(creator._id) ?? 0,
      })),
    },
    null,
    "Featured creators retrieved"
  );
}

/** GET /api/discovery/reviews?limit= */
export async function listRecentReviews(req, res) {
  const limit = parseLimit(req.query?.limit, 4, 10);

  // Only moderated (approved) reviews are public.
  const reviews = await Review.find({ moderationStatus: "approved" })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const productDocs = reviews.length
    ? await Product.find({ _id: { $in: reviews.map((review) => review.product) } })
        .select("title")
        .lean()
    : [];
  const productTitles = new Map(productDocs.map((doc) => [String(doc._id), doc.title]));

  return success(
    res,
    200,
    {
      reviews: reviews.map((review) => ({
        id: String(review._id),
        rating: review.rating,
        content: typeof review.content === "string" ? review.content.slice(0, 240) : "",
        // Privacy-safe label: buyer identity is never exposed here.
        author: "Verified Buyer",
        productId: String(review.product),
        productTitle: productTitles.get(String(review.product)) ?? null,
        createdAt: review.createdAt,
      })),
    },
    null,
    "Recent reviews retrieved"
  );
}
