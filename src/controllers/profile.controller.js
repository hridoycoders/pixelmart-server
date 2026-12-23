// Profile controller for PixelMart.
// Safe display and update of the authenticated user's own profile.
// Only the display name is editable; role, email, blocked status and
// credentials are server-controlled and cannot be changed here.

import mongoose from "mongoose";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { getNativeDb } from "../config/database.js";
import { updateProfileSchema } from "../middleware/validation.mjs";

function requireDb() {
  const db = getNativeDb();
  if (!db) throw new AppError(503, "Database unavailable", "ERR_DATABASE_UNAVAILABLE");
  return db;
}

function toObjectId(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, "Invalid user ID", "ERR_INVALID_USER_ID");
  }
  return new mongoose.Types.ObjectId(id);
}

const SAFE_PROJECTION = { _id: 1, name: 1, email: 1, role: 1, isBlocked: 1, createdAt: 1 };

function mapProfile(user) {
  return {
    id: String(user._id),
    name: typeof user.name === "string" ? user.name : null,
    email: typeof user.email === "string" ? user.email : null,
    role: typeof user.role === "string" ? user.role : "buyer",
    isBlocked: user.isBlocked === true,
    createdAt: user.createdAt ?? null,
  };
}

/** GET /api/buyer/profile */
export async function getProfile(req, res) {
  const db = requireDb();
  const user = await db.collection("users").findOne({ _id: toObjectId(req.user.id) }, { projection: SAFE_PROJECTION });
  if (!user) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");
  return success(res, 200, { user: mapProfile(user) }, null, "Profile retrieved");
}

/** PUT /api/buyer/profile - updates the display name only. */
export async function updateProfile(req, res) {
  const parsed = updateProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
    error.errors = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    throw error;
  }

  const db = requireDb();
  const userId = toObjectId(req.user.id);
  const result = await db.collection("users").updateOne({ _id: userId }, { $set: { name: parsed.data.name } });
  if (result.matchedCount === 0) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");

  const user = await db.collection("users").findOne({ _id: userId }, { projection: SAFE_PROJECTION });
  return success(res, 200, { user: mapProfile(user) }, null, "Profile updated");
}
