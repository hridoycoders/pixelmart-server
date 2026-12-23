// AI recommendation routes for PixelMart.
// Public discovery endpoints (mounted at /api/products BEFORE the generic
// product router so /recommendations is not captured by /:id).
//
// Optional authentication: a valid Buyer session personalizes results
// (purchased products excluded); anonymous requests still work.
//
// A small in-memory fixed-window rate limiter protects the AI provider from
// abuse and uncontrolled cost. Note: it is per-process (single instance).

import { Router } from "express";
import {
  getGeneralRecommendations,
  getRelatedRecommendations,
} from "../controllers/recommendation.controller.js";
import { requireOptionalAuth } from "../middleware/auth.mjs";

export const recommendationRouter = Router();

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const rateLimitHits = new Map();

function aiRateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = rateLimitHits.get(key);

  if (!entry || entry.resetAt <= now) {
    rateLimitHits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }

  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return res.status(429).json({
      success: false,
      error: "Too many recommendation requests; please try again shortly",
      code: "ERR_RATE_LIMITED",
    });
  }
  return next();
}

/** GET /api/products/recommendations - AI discovery */
recommendationRouter.get("/recommendations", aiRateLimit, requireOptionalAuth(), getGeneralRecommendations);

/** GET /api/products/:productId/recommendations - AI related products */
recommendationRouter.get("/:productId/recommendations", aiRateLimit, requireOptionalAuth(), getRelatedRecommendations);
