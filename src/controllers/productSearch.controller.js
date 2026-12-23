// Public product search for PixelMart.
// Server-side search, filtering, sorting and pagination over approved,
// active products only.
//
// Safety:
// - All query parameters are validated by a strict Zod schema (unknown keys,
//   including raw MongoDB operators, are rejected).
// - User text is regex-escaped before use (no regex injection).
// - Private fields (fileId/storage keys) are never returned.

import mongoose from "mongoose";
import { Product } from "../models/product.model.js";
import { Category } from "../models/category.model.js";
import { Review } from "../models/review.model.js";
import { Order } from "../models/order.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { parsePage, parseLimit, calculateSkip } from "../utils/pagination.mjs";
import { productSearchQuerySchema } from "../middleware/validation.mjs";

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Public product projection - never includes fileId or preview storage keys. */
function mapPublicProduct(product, { categoryNames, ratings, unitsSold }) {
  return {
    id: String(product._id),
    title: product.title,
    shortDescription: product.shortDescription,
    price: product.price,
    discountPrice: product.discountPrice ?? null,
    thumbnail: product.thumbnail,
    category: categoryNames.get(String(product.category)) ?? null,
    categoryId: product.category ? String(product.category) : null,
    seller: product.seller ?? null,
    fileType: product.fileType ?? null,
    rating: ratings.get(String(product._id))?.average ?? 0,
    reviewCount: ratings.get(String(product._id))?.count ?? 0,
    unitsSold: unitsSold?.get(String(product._id)) ?? 0,
    createdAt: product.createdAt,
  };
}

async function enrich(pageProducts) {
  const categoryIds = [...new Set(pageProducts.map((p) => String(p.category)).filter(Boolean))];
  const categories = categoryIds.length
    ? await Category.find({ _id: { $in: categoryIds } }).select("name").lean()
    : [];
  const categoryNames = new Map(categories.map((category) => [String(category._id), category.name]));

  const productIds = pageProducts.map((p) => p._id);
  const ratingRows = productIds.length
    ? await Review.aggregate([
        { $match: { product: { $in: productIds }, moderationStatus: "approved" } },
        { $group: { _id: "$product", average: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
    : [];
  const ratings = new Map(ratingRows.map((row) => [String(row._id), { average: Math.round(row.average * 10) / 10, count: row.count }]));

  return { categoryNames, ratings };
}

/**
 * GET /api/products/search
 * Query: q, category, minPrice, maxPrice, minRating, fileType, sort, page, limit
 */
export async function searchProducts(req, res) {
  const parsed = productSearchQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
    error.errors = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    throw error;
  }

  const { q, category, minPrice, maxPrice, minRating, fileType, sort = "newest" } = parsed.data;
  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = { approvalStatus: "approved", active: true };

  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    // Title, tags and file type are searchable; descriptions are not (untrusted long text).
    filter.$or = [{ title: rx }, { tags: rx }];
  }

  if (category) {
    const categoryQuery = mongoose.isValidObjectId(category)
      ? { _id: new mongoose.Types.ObjectId(category) }
      : { $or: [{ slug: category.toLowerCase() }, { name: new RegExp(`^${escapeRegex(category)}$`, "i") }] };
    const categoryDoc = await Category.findOne({ ...categoryQuery, active: true }).select("_id").lean();
    if (!categoryDoc) {
      // Unknown category: an honest empty result page.
      return success(res, 200, { products: [] }, { page: 1, limit, total: 0, totalPages: 1, hasNextPage: false, hasPrevPage: false }, "Products retrieved");
    }
    filter.category = categoryDoc._id;
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined) filter.price.$gte = minPrice;
    if (maxPrice !== undefined) filter.price.$lte = maxPrice;
  }

  if (fileType) {
    filter.fileType = fileType.toLowerCase();
  }

  if (minRating !== undefined) {
    const rated = await Review.aggregate([
      { $match: { moderationStatus: "approved" } },
      { $group: { _id: "$product", average: { $avg: "$rating" } } },
      { $match: { average: { $gte: minRating } } },
      { $project: { _id: 1 } },
    ]);
    filter._id = { $in: rated.map((row) => row._id) };
  }

  const projection = "title shortDescription price discountPrice thumbnail category seller fileType createdAt";

  let products;
  let total;
  let unitsSold = null;

  if (sort === "best_selling") {
    // Real sales ranking from completed orders (units sold per product).
    const ranking = await Order.aggregate([
      { $match: { paymentStatus: "completed" } },
      { $unwind: "$items" },
      { $group: { _id: "$items.product", units: { $sum: "$items.quantity" } } },
      { $sort: { units: -1 } },
    ]);
    unitsSold = new Map(ranking.map((row) => [String(row._id), row.units]));

    const all = await Product.find(filter).select(projection).lean();
    all.sort(
      (a, b) =>
        (unitsSold.get(String(b._id)) ?? 0) - (unitsSold.get(String(a._id)) ?? 0) ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    total = all.length;
    products = all.slice(skip, skip + limit);
  } else {
    const sortSpec =
      sort === "price_asc"
        ? { price: 1, _id: 1 }
        : sort === "price_desc"
          ? { price: -1, _id: 1 }
          : { createdAt: -1, _id: -1 };

    [total, products] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter).sort(sortSpec).skip(skip).limit(limit).select(projection).lean(),
    ]);
  }

  const { categoryNames, ratings } = await enrich(products);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    { products: products.map((product) => mapPublicProduct(product, { categoryNames, ratings, unitsSold })) },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Products retrieved"
  );
}
