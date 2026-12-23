// Public category controller for PixelMart.
// Exposes active categories for product filtering (no private data).

import { Category } from "../models/category.model.js";
import { success } from "../utils/ResponseHandler.js";

/** GET /api/categories */
export async function listPublicCategories(req, res) {
  const categories = await Category.find({ active: true })
    .select("name slug image description")
    .sort({ name: 1 })
    .lean();

  return success(
    res,
    200,
    {
      categories: categories.map((category) => ({
        id: String(category._id),
        name: category.name,
        slug: category.slug,
        image: category.image,
        description: category.description ?? null,
      })),
    },
    null,
    "Categories retrieved"
  );
}
