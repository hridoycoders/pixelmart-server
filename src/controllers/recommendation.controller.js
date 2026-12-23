// Recommendation controller for PixelMart.
// Public AI-powered product discovery with optional buyer personalization
// (purchased products are excluded for the authenticated buyer only).
//
// Never returns AI-provided product data: only server-verified products.
// Never returns provider configuration or credentials.

import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { recommendationQuerySchema } from "../middleware/validation.mjs";
import { getRecommendations } from "../services/recommendation.service.js";

function parseQuery(req) {
  const parsed = recommendationQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
    error.errors = parsed.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw error;
  }
  return parsed.data;
}

/** Only a verified buyer session enables personalization. */
function buyerIdFrom(req) {
  return req.user?.role === "buyer" ? req.user.id : null;
}

/**
 * GET /api/products/recommendations?limit=
 * General AI-powered product discovery.
 */
export async function getGeneralRecommendations(req, res) {
  const query = parseQuery(req);
  const result = await getRecommendations({
    contextType: "general",
    buyerId: buyerIdFrom(req),
    limit: query.limit,
  });
  return success(res, 200, result, null, "AI product recommendations retrieved");
}

/**
 * GET /api/products/:productId/recommendations?limit=
 * Related products for a product being viewed.
 */
export async function getRelatedRecommendations(req, res) {
  const query = parseQuery(req);
  const result = await getRecommendations({
    contextType: "related",
    currentProductId: req.params.productId,
    buyerId: buyerIdFrom(req),
    limit: query.limit,
  });
  return success(res, 200, result, null, "AI related products retrieved");
}
