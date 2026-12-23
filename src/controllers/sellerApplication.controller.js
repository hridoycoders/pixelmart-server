// Seller application controller for PixelMart.
// Buyer -> Seller application workflow with admin approval.
//
// Role safety:
// - Seller role is NEVER granted from client input; only admin approval of a
//   pending application promotes a buyer.
// - Better Auth stores users with `_id` as ObjectId (no `id` field) while the
//   session exposes a string ID, so updates target `_id` with a converted
//   ObjectId. Better Auth reloads the user from the database on every
//   request, so the new role applies to the next request (verified by tests).
// - The role update is conditional on the current role being "buyer": an
//   existing seller/admin can never be overwritten.

import mongoose from "mongoose";
import { SellerApplication } from "../models/sellerApplication.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { getNativeDb } from "../config/database.js";
import { parsePage, parseLimit, calculateSkip } from "../utils/pagination.mjs";
import {
  sellerApplicationSchema,
  sellerApplicationListQuerySchema,
  sellerApplicationModerateSchema,
} from "../middleware/validation.mjs";

function requireUserId(req) {
  const userId = req.user?.id;
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new AppError(401, "Authenticated user is required", "ERR_UNAUTHENTICATED");
  }
  return userId;
}

function validationError(zodError) {
  const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
  error.errors = zodError.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  return error;
}

function toObjectId(userId) {
  if (!mongoose.isValidObjectId(userId)) return null;
  return new mongoose.Types.ObjectId(userId);
}

function mapApplication(application) {
  return {
    id: String(application._id),
    storeName: application.storeName,
    storeDescription: application.storeDescription,
    status: application.status,
    rejectionReason: application.rejectionReason ?? null,
    reviewedAt: application.reviewedAt ?? null,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  };
}

// ============================================================
// POST /api/buyer/seller-applications
// ============================================================

export async function createSellerApplication(req, res) {
  const applicant = requireUserId(req);

  const parsed = sellerApplicationSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  // Only one pending application at a time (also enforced by a partial unique index).
  const pending = await SellerApplication.findOne({ applicant, status: "pending" }).lean();
  if (pending) {
    throw new AppError(409, "You already have a pending seller application", "ERR_APPLICATION_PENDING");
  }

  let application;
  try {
    application = await SellerApplication.create({
      applicant,
      storeName: parsed.data.storeName,
      storeDescription: parsed.data.storeDescription,
      status: "pending",
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(409, "You already have a pending seller application", "ERR_APPLICATION_PENDING");
    }
    throw error;
  }

  // Mirror the status on the Better Auth user field (non-authoritative display).
  const db = getNativeDb();
  const objectId = toObjectId(applicant);
  if (db && objectId) {
    await db.collection("users").updateOne({ _id: objectId }, { $set: { sellerApplication: "pending" } });
  }

  return success(res, 201, { application: mapApplication(application) }, null, "Seller application submitted");
}

// ============================================================
// GET /api/buyer/seller-applications/me
// ============================================================

export async function getMySellerApplication(req, res) {
  const applicant = requireUserId(req);

  const application = await SellerApplication.findOne({ applicant }).sort({ createdAt: -1 }).lean();

  return success(
    res,
    200,
    { application: application ? mapApplication(application) : null },
    null,
    application ? "Seller application retrieved" : "No seller application found"
  );
}

// ============================================================
// GET /api/admin/seller-applications
// ============================================================

export async function listSellerApplications(req, res) {
  const parsed = sellerApplicationListQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = {};
  if (parsed.data.status) filter.status = parsed.data.status;

  const [total, applications] = await Promise.all([
    SellerApplication.countDocuments(filter),
    SellerApplication.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const db = getNativeDb();
  const objectIds = applications
    .map((application) => toObjectId(application.applicant))
    .filter(Boolean);
  const users = db
    ? await db
        .collection("users")
        .find({ _id: { $in: objectIds } })
        .project({ _id: 1, name: 1, email: 1, role: 1 })
        .toArray()
    : [];
  const userMap = new Map(users.map((user) => [String(user._id), user]));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return success(
    res,
    200,
    {
      applications: applications.map((application) => {
        const user = userMap.get(String(application.applicant));
        return {
          ...mapApplication(application),
          applicant: {
            name: user?.name ?? null,
            email: user?.email ?? null,
            role: user?.role ?? null,
          },
        };
      }),
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Seller applications retrieved"
  );
}

// ============================================================
// PATCH /api/admin/seller-applications/:applicationId/approve
// ============================================================

export async function approveSellerApplication(req, res) {
  const adminId = requireUserId(req);
  const { applicationId } = req.params;

  if (!mongoose.isValidObjectId(applicationId)) {
    throw new AppError(400, "Invalid application ID", "ERR_INVALID_APPLICATION_ID");
  }

  // Atomic claim: only one admin can move pending -> approved.
  const application = await SellerApplication.findOneAndUpdate(
    { _id: applicationId, status: "pending" },
    { $set: { status: "approved", reviewedBy: adminId, reviewedAt: new Date(), rejectionReason: null } },
    { new: true }
  );

  if (!application) {
    const exists = await SellerApplication.findById(applicationId).lean();
    if (!exists) throw new AppError(404, "Seller application not found", "ERR_APPLICATION_NOT_FOUND");
    throw new AppError(409, "Seller application was already reviewed", "ERR_APPLICATION_ALREADY_REVIEWED");
  }

  // Promote the applicant - conditional on the current role being "buyer".
  const db = getNativeDb();
  const objectId = toObjectId(application.applicant);
  if (!db || !objectId) {
    throw new AppError(500, "Could not resolve the applicant account", "ERR_APPLICANT_NOT_FOUND");
  }

  const roleUpdate = await db.collection("users").updateOne(
    { _id: objectId, role: "buyer" },
    { $set: { role: "seller", sellerApplication: "approved" } }
  );

  if (roleUpdate.matchedCount === 0) {
    const user = await db.collection("users").findOne({ _id: objectId });
    if (!user) {
      throw new AppError(404, "Applicant account not found", "ERR_APPLICANT_NOT_FOUND");
    }
    if (user.role === "seller" || user.role === "admin") {
      // Already elevated - never overwrite. Record the display status only.
      await db.collection("users").updateOne({ _id: objectId }, { $set: { sellerApplication: "approved" } });
    } else {
      throw new AppError(500, "Applicant role could not be updated", "ERR_ROLE_UPDATE_FAILED");
    }
  }

  return success(
    res,
    200,
    { application: mapApplication(application), roleGranted: roleUpdate.modifiedCount === 1 },
    null,
    "Seller application approved"
  );
}

// ============================================================
// PATCH /api/admin/seller-applications/:applicationId/reject
// ============================================================

export async function rejectSellerApplication(req, res) {
  const adminId = requireUserId(req);
  const { applicationId } = req.params;

  if (!mongoose.isValidObjectId(applicationId)) {
    throw new AppError(400, "Invalid application ID", "ERR_INVALID_APPLICATION_ID");
  }

  const parsed = sellerApplicationModerateSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);
  if (parsed.data.action !== "reject") {
    throw new AppError(400, "This endpoint only rejects applications", "ERR_INVALID_ACTION");
  }

  // Atomic claim: pending -> rejected. Never grants seller permissions.
  const application = await SellerApplication.findOneAndUpdate(
    { _id: applicationId, status: "pending" },
    {
      $set: {
        status: "rejected",
        reviewedBy: adminId,
        reviewedAt: new Date(),
        rejectionReason: parsed.data.rejectionReason,
      },
    },
    { new: true }
  );

  if (!application) {
    const exists = await SellerApplication.findById(applicationId).lean();
    if (!exists) throw new AppError(404, "Seller application not found", "ERR_APPLICATION_NOT_FOUND");
    throw new AppError(409, "Seller application was already reviewed", "ERR_APPLICATION_ALREADY_REVIEWED");
  }

  // Display-state only: the role is NOT changed on rejection.
  const db = getNativeDb();
  const objectId = toObjectId(application.applicant);
  if (db && objectId) {
    await db.collection("users").updateOne({ _id: objectId, role: "buyer" }, { $set: { sellerApplication: "rejected" } });
  }

  return success(res, 200, { application: mapApplication(application) }, null, "Seller application rejected");
}
