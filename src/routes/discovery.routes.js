// Public discovery routes for PixelMart (homepage data).
// Read-only, no authentication required, no private data.

import { Router } from "express";
import { listFeaturedCreators, listRecentReviews } from "../controllers/discovery.controller.js";

export const discoveryRouter = Router();

/** GET /api/discovery/creators?limit= - Approved stores with product counts */
discoveryRouter.get("/creators", listFeaturedCreators);

/** GET /api/discovery/reviews?limit= - Recent approved reviews */
discoveryRouter.get("/reviews", listRecentReviews);
