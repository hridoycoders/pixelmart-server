// Public category routes for PixelMart.

import { Router } from "express";
import { listPublicCategories } from "../controllers/category.controller.js";

export const publicCategoryRouter = Router();

publicCategoryRouter.get("/", listPublicCategories);
