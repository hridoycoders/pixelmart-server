import { Router } from "express";
import { getDatabaseStatus } from "../config/database.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: "ok",
      database: getDatabaseStatus(),
    },
  });
});
