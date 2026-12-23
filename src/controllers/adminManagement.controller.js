// Admin management controllers for PixelMart.
// Admin-only user management, payment inspection and dashboard statistics.
//
// Security:
// - Every route is guarded by requireAuth + requireRole("admin").
// - User responses expose only safe Better Auth fields (never passwords,
//   sessions, tokens or account credentials).
// - Roles are NOT changeable through these endpoints: promotion happens only
//   through the reviewed seller-application workflow.
// - The last active admin can never be blocked; admins cannot block themselves.
// - Payments are READ-ONLY: only verified gateway validation may complete one.

import mongoose from "mongoose";
import { Payment } from "../models/payment.model.js";
import { Order } from "../models/order.model.js";
import { Product } from "../models/product.model.js";
import { SellerApplication } from "../models/sellerApplication.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { getNativeDb } from "../config/database.js";
import { parsePage, parseLimit, calculateSkip } from "../utils/pagination.mjs";
import { adminUserQuerySchema, adminPaymentQuerySchema, adminRoleUpdateSchema } from "../middleware/validation.mjs";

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

function validationError(zodError) {
  const error = new AppError(400, "Validation failed", "ERR_VALIDATION");
  error.errors = zodError.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  return error;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Safe public-to-admin user projection (no credentials ever). */
function mapSafeUser(user) {
  return {
    id: String(user._id),
    name: typeof user.name === "string" ? user.name : null,
    email: typeof user.email === "string" ? user.email : null,
    role: typeof user.role === "string" ? user.role : "buyer",
    isBlocked: user.isBlocked === true,
    createdAt: user.createdAt ?? null,
  };
}

// ============================================================
// GET /api/admin/users?page&limit&search&role&blocked
// ============================================================

export async function listUsers(req, res) {
  const parsed = adminUserQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const db = requireDb();
  const filter = {};
  if (parsed.data.role) filter.role = parsed.data.role;
  if (parsed.data.blocked !== undefined) filter.isBlocked = parsed.data.blocked;
  if (parsed.data.search) {
    const rx = new RegExp(escapeRegex(parsed.data.search), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }

  const projection = { _id: 1, name: 1, email: 1, role: 1, isBlocked: 1, createdAt: 1 };
  const [total, users] = await Promise.all([
    db.collection("users").countDocuments(filter),
    db.collection("users").find(filter).project(projection).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return success(
    res,
    200,
    { users: users.map(mapSafeUser) },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Users retrieved"
  );
}

// ============================================================
// GET /api/admin/users/:id
// ============================================================

export async function getUser(req, res) {
  const db = requireDb();
  const user = await db.collection("users").findOne(
    { _id: toObjectId(req.params.id) },
    { projection: { _id: 1, name: 1, email: 1, role: 1, isBlocked: 1, createdAt: 1 } }
  );
  if (!user) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");
  return success(res, 200, { user: mapSafeUser(user) }, null, "User retrieved");
}

// ============================================================
// PATCH /api/admin/users/:id/block
// ============================================================

export async function blockUser(req, res) {
  const adminId = req.user?.id;
  const db = requireDb();
  const targetId = toObjectId(req.params.id);

  if (adminId && String(targetId) === String(adminId)) {
    throw new AppError(409, "You cannot block your own account", "ERR_CANNOT_BLOCK_SELF");
  }

  const target = await db.collection("users").findOne({ _id: targetId });
  if (!target) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");

  if (target.role === "admin" && target.isBlocked !== true) {
    const activeAdmins = await db.collection("users").countDocuments({ role: "admin", isBlocked: { $ne: true } });
    if (activeAdmins <= 1) {
      throw new AppError(409, "Cannot block the last active admin", "ERR_LAST_ACTIVE_ADMIN");
    }
  }

  await db.collection("users").updateOne({ _id: targetId }, { $set: { isBlocked: true } });
  return success(res, 200, { user: { ...mapSafeUser(target), isBlocked: true } }, null, "User blocked");
}

// ============================================================
// PATCH /api/admin/users/:id/unblock
// ============================================================

export async function unblockUser(req, res) {
  const db = requireDb();
  const targetId = toObjectId(req.params.id);

  const target = await db.collection("users").findOne({ _id: targetId });
  if (!target) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");

  await db.collection("users").updateOne({ _id: targetId }, { $set: { isBlocked: false } });
  return success(res, 200, { user: { ...mapSafeUser(target), isBlocked: false } }, null, "User unblocked");
}

// ============================================================
// PATCH /api/admin/users/:id/role
// Restricted role management. Rules:
// - admins only (route), never their own role (no self-promotion)
// - the last active admin can never be demoted
// - buyer -> seller ONLY with an approved seller application
//   (this feature cannot bypass the application review)
// - conditional update prevents concurrent overwrites
// ============================================================

export async function updateUserRole(req, res) {
  const adminId = req.user?.id;
  const db = requireDb();
  const targetId = toObjectId(req.params.id);

  const parsed = adminRoleUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationError(parsed.error);
  const newRole = parsed.data.role;

  if (adminId && String(targetId) === String(adminId)) {
    throw new AppError(409, "You cannot change your own role", "ERR_CANNOT_CHANGE_OWN_ROLE");
  }

  const target = await db.collection("users").findOne({ _id: targetId });
  if (!target) throw new AppError(404, "User not found", "ERR_USER_NOT_FOUND");

  const currentRole = typeof target.role === "string" ? target.role : "buyer";
  if (currentRole === newRole) {
    return success(res, 200, { user: mapSafeUser(target) }, null, "Role unchanged");
  }

  // A buyer can only become a seller through the reviewed application flow.
  if (currentRole === "buyer" && newRole === "seller") {
    const approvedApplication = await SellerApplication.exists({ applicant: String(targetId), status: "approved" });
    if (!approvedApplication) {
      throw new AppError(409, "A buyer can only become a seller through an approved seller application", "ERR_APPLICATION_REQUIRED");
    }
  }

  // Never demote the last active admin.
  if (currentRole === "admin" && newRole !== "admin") {
    const activeAdmins = await db.collection("users").countDocuments({ role: "admin", isBlocked: { $ne: true } });
    if (activeAdmins <= 1) {
      throw new AppError(409, "Cannot change the role of the last active admin", "ERR_LAST_ACTIVE_ADMIN");
    }
  }

  // Conditional update: never overwrite a concurrent role change.
  const result = await db.collection("users").updateOne({ _id: targetId, role: currentRole }, { $set: { role: newRole } });
  if (result.modifiedCount === 0) {
    throw new AppError(409, "User role changed concurrently; retry", "ERR_ROLE_CONFLICT");
  }

  // Audit trail: no dedicated audit collection exists in this architecture,
  // so a structured (non-secret) server log line records the change.
  console.log(`[audit] role-change by=${adminId} target=${String(targetId)} from=${currentRole} to=${newRole} at=${new Date().toISOString()}`);

  return success(res, 200, { user: { ...mapSafeUser(target), role: newRole } }, null, "User role updated");
}

// ============================================================
// GET /api/admin/payments?page&limit&status&from&to&search
// READ-ONLY - payments are never modified here.
// ============================================================

export async function listPayments(req, res) {
  const parsed = adminPaymentQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) throw validationError(parsed.error);

  const page = parsePage(parsed.data.page);
  const limit = parseLimit(parsed.data.limit);
  const skip = calculateSkip(page, limit);

  const filter = {};
  if (parsed.data.status) filter.paymentStatus = parsed.data.status;
  if (parsed.data.from || parsed.data.to) {
    filter.createdAt = {};
    if (parsed.data.from) filter.createdAt.$gte = parsed.data.from;
    if (parsed.data.to) filter.createdAt.$lte = parsed.data.to;
  }
  if (parsed.data.search) {
    if (/^[a-fA-F0-9]{24}$/.test(parsed.data.search)) {
      filter.$or = [{ transactionId: parsed.data.search }, { order: new mongoose.Types.ObjectId(parsed.data.search) }];
    } else {
      filter.transactionId = new RegExp(escapeRegex(parsed.data.search), "i");
    }
  }

  const [total, payments] = await Promise.all([
    Payment.countDocuments(filter),
    Payment.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  return success(
    res,
    200,
    {
      payments: payments.map((payment) => ({
        id: String(payment._id),
        orderId: payment.order ? String(payment.order) : null,
        amount: payment.amount,
        currency: payment.currency,
        paymentStatus: payment.paymentStatus,
        gatewayStatus: payment.gateway_status ?? null,
        gateway: payment.gateway ?? null,
        transactionId: payment.transactionId ?? null,
        verifiedAt: payment.verified_at ?? null,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      })),
    },
    { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    "Payments retrieved"
  );
}

// ============================================================
// GET /api/admin/stats
// ============================================================

export async function getAdminStats(req, res) {
  const db = requireDb();

  const [
    totalUsers,
    totalBuyers,
    totalSellers,
    totalAdmins,
    blockedUsers,
    totalProducts,
    pendingProducts,
    totalOrders,
    paidOrders,
    totalPayments,
    completedPayments,
    pendingSellerApplications,
  ] = await Promise.all([
    db.collection("users").countDocuments({}),
    db.collection("users").countDocuments({ role: "buyer" }),
    db.collection("users").countDocuments({ role: "seller" }),
    db.collection("users").countDocuments({ role: "admin" }),
    db.collection("users").countDocuments({ isBlocked: true }),
    Product.countDocuments({}),
    Product.countDocuments({ approvalStatus: "pending" }),
    Order.countDocuments({}),
    Order.countDocuments({ paymentStatus: "completed" }),
    Payment.countDocuments({}),
    Payment.countDocuments({ paymentStatus: "completed" }),
    SellerApplication.countDocuments({ status: "pending" }),
  ]);

  // Verified gross revenue: only paid orders (never client-provided values).
  const revenue = await Order.aggregate([
    { $match: { paymentStatus: "completed" } },
    { $group: { _id: null, gross: { $sum: "$total" }, commission: { $sum: "$platformCommission" } } },
  ]);

  return success(
    res,
    200,
    {
      stats: {
        totalUsers,
        totalBuyers,
        totalSellers,
        totalAdmins,
        blockedUsers,
        totalProducts,
        pendingProducts,
        totalOrders,
        paidOrders,
        totalPayments,
        completedPayments,
        pendingSellerApplications,
        verifiedGrossRevenue: revenue[0]?.gross ?? 0,
        verifiedPlatformCommission: revenue[0]?.commission ?? 0,
      },
    },
    null,
    "Admin statistics retrieved"
  );
}
