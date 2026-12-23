// Authentication and authorization middleware for PixelMart.
// Express-compatible guards backed by the Better Auth instance mounted in
// server.js (global.betterAuthInstance) or req.app.locals.betterAuth.
//
// Previously these guards were built with better-call's createAuthMiddleware,
// which expects a better-call context rather than (req, res, next) - every
// protected request hung. They are now plain Express middleware that resolve
// the session via Better Auth's documented `auth.api.getSession({ headers })`.

import { fromNodeHeaders } from "better-auth/node";
import mongoose from "mongoose";
import { AppError } from "../utils/AppError.js";

// Valid role strings supported by the application
const VALID_ROLES = ["buyer", "seller", "admin"];

/**
 * Resolve the Better Auth instance for a request.
 * @param {import('express').Request} req
 */
function getAuthInstance(req) {
  return req?.app?.locals?.betterAuth ?? globalThis.betterAuthInstance ?? null;
}

/**
 * Resolve the verified user for a request, reusing one already attached by an
 * earlier guard. Never trusts client-supplied identity.
 *
 * @param {import('express').Request} req
 * @returns {Promise<{ id: string, role: string, isBlocked: boolean } | null>}
 */
async function resolveUser(req) {
  if (req.user?.id) {
    return req.user;
  }

  const auth = getAuthInstance(req);
  if (!auth?.api?.getSession) {
    throw new AppError(503, "Authentication service is unavailable", "ERR_AUTH_UNAVAILABLE");
  }

  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers ?? {}),
  });

  if (!session?.user?.id) {
    return null;
  }

  req.user = {
    id: session.user.id,
    role: session.user.role || "buyer",
    isBlocked: session.user.isBlocked ?? false,
  };
  return req.user;
}

/**
 * Express middleware requiring a verified Better Auth session.
 * Attaches the verified user to req.user and rejects with 401 otherwise.
 * Extra arguments are accepted for backward compatibility but ignored.
 *
 * @returns {import('express').RequestHandler}
 */
function _requireAuth() {
  return async function requireAuthMiddleware(req, res, next) {
    try {
      const user = await resolveUser(req);
      if (!user) {
        throw new AppError(401, "Authentication required", "ERR_UNAUTHORIZED");
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Express middleware that attaches a verified user when a session exists,
 * but never rejects the request (for public endpoints with optional
 * personalization).
 *
 * @returns {import('express').RequestHandler}
 */
function _requireOptionalAuth() {
  return async function optionalAuthMiddleware(req, res, next) {
    try {
      await resolveUser(req);
    } catch {
      // Optional authentication: ignore missing/unavailable sessions.
    }
    next();
  };
}

/**
 * Middleware that requires one of the specified roles.
 * Only server-verified roles are allowed (buyer, seller, admin).
 * Clients cannot supply role information.
 *
 * @param {...string} allowedRoles - Roles that are allowed (buyer, seller, admin)
 * @returns {import('express').RequestHandler} - Express middleware
 */
function _requireRole(...allowedRoles) {
  // Validate allowedRoles - only accept valid role strings
  const validInputRoles = allowedRoles.filter(
    (r) => typeof r === "string" && VALID_ROLES.includes(r)
  );

  if (validInputRoles.length === 0) {
    throw new Error(
      `requireRole requires at least one valid role. Valid roles: ${VALID_ROLES.join(", ")}`
    );
  }

  return async function requireRoleMiddleware(req, res, next) {
    try {
      const user = await resolveUser(req);
      if (!user) {
        throw new AppError(401, "Authentication required", "ERR_UNAUTHORIZED");
      }

      const userRole = user.role || "buyer";
      if (!validInputRoles.includes(userRole)) {
        throw new AppError(
          403,
          `Insufficient role. Required: [${validInputRoles.join(", ")}], Got: ${userRole}`,
          "ERR_FORBIDDEN"
        );
      }

      req.userRole = userRole;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Middleware that checks if the authenticated user is blocked.
 * A blocked account must not access protected application routes.
 * The check uses the verified database-backed user information.
 * Does not trust client-supplied isBlocked values.
 *
 * @param {object} [config={}] - Configuration object
 * @param {number} [config.forbiddenStatus=403] - HTTP status for blocked access
 * @param {string} [config.errorMessage="Account is blocked"] - Custom error message
 * @returns {import('express').RequestHandler} - Express middleware
 */
function _requireNotBlocked(config = {}) {
  const {
    forbiddenStatus = 403,
    errorMessage = "Account is blocked",
  } = config;

  return async function requireNotBlockedMiddleware(req, res, next) {
    try {
      const user = await resolveUser(req);
      if (!user) {
        throw new AppError(401, "Authentication required", "ERR_UNAUTHORIZED");
      }
      if (user.isBlocked === true) {
        throw new AppError(forbiddenStatus, errorMessage, "ERR_ACCOUNT_BLOCKED");
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Middleware that verifies the authenticated user owns a resource.
 *
 * Repaired: the legacy implementation was a better-call middleware that read
 * a non-existent `ctx.context.model` and could never run under Express. It is
 * now plain Express middleware that resolves the Mongoose model by name
 * (case-insensitive) and enforces the same contract:
 * - resource ID read from params/body/query by `idParam`,
 * - owner compared on `ownerField` with the verified session user ID,
 * - admins bypass the owner check,
 * - verified resource attached to req.verifiedResource / req.resourceId.
 *
 * @param {object} config - Configuration object
 * @param {string} config.model - Mongoose model name of the resource (e.g. "product")
 * @param {string} [config.ownerField="userId"] - Field on the resource that holds the user ID
 * @param {string} [config.idParam="resourceId"] - Request parameter name containing the resource ID
 * @param {number} [config.forbiddenStatus=403] - HTTP status for forbidden access
 * @returns {import('express').RequestHandler}
 */
function _requireOwnership(config = {}) {
  const {
    model: modelName,
    ownerField = "userId",
    idParam = "resourceId",
    forbiddenStatus = 403,
  } = config;

  return async function requireOwnershipMiddleware(req, res, next) {
    try {
      const user = await resolveUser(req);
      if (!user) {
        throw new AppError(401, "Authentication required", "ERR_UNAUTHORIZED");
      }

      const resourceId = req.params?.[idParam] || req.body?.[idParam] || req.query?.[idParam];
      if (!resourceId) {
        throw new AppError(400, `Missing required parameter: ${idParam}`, "ERR_MISSING_PARAM");
      }
      if (!modelName) {
        throw new AppError(500, "Ownership check is misconfigured (missing model)", "ERR_OWNERSHIP_CONFIG");
      }

      const Model = Object.values(mongoose.models).find(
        (m) => m.modelName.toLowerCase() === String(modelName).toLowerCase()
      );
      if (!Model) {
        throw new AppError(500, `Ownership model not found: ${modelName}`, "ERR_OWNERSHIP_MODEL");
      }
      if (!mongoose.isValidObjectId(resourceId)) {
        throw new AppError(400, "Invalid resource ID format", "ERR_INVALID_ID");
      }

      const resource = await Model.findById(resourceId).lean();
      if (!resource) {
        throw new AppError(404, "Resource not found", "ERR_RESOURCE_NOT_FOUND");
      }

      if (resource[ownerField] !== user.id && user.role !== "admin") {
        throw new AppError(forbiddenStatus, "Ownership mismatch. Resource owned by another user.", "ERR_FORBIDDEN");
      }

      req.verifiedResource = resource;
      req.resourceId = resourceId;
      next();
    } catch (error) {
      next(error);
    }
  };
}

// Public API exports
export const requireAuth = _requireAuth;
export const requireOptionalAuth = _requireOptionalAuth;
export const requireRole = _requireRole;
export const requireOwnership = _requireOwnership;
export const requireNotBlocked = _requireNotBlocked;

// Alias for backward compatibility / convenience
export { _requireAuth, _requireOptionalAuth, _requireRole, _requireOwnership, _requireNotBlocked };
