// Authentication and authorization middleware for PixelMart.
// Express-compatible guards backed by the Better Auth instance mounted in
// server.js (global.betterAuthInstance) or req.app.locals.betterAuth.
//
// Previously these guards were built with better-call's createAuthMiddleware,
// which expects a better-call context rather than (req, res, next) - every
// protected request hung. They are now plain Express middleware that resolve
// the session via Better Auth's documented `auth.api.getSession({ headers })`.

import { fromNodeHeaders } from "better-auth/node";
import { createAuthMiddleware } from "@better-auth/core/api";
import { APIError } from "@better-auth/core/error";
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
 * KNOWN LIMITATION: this legacy guard still uses better-call's
 * createAuthMiddleware and the Better Auth adapter context, which does not
 * work as Express middleware. It is retained for API compatibility only and
 * must NOT be used for new endpoints - payment ownership is enforced inside
 * the payment-session service instead.
 *
 * @param {object} config - Configuration object
 * @param {string} [config.ownerField="userId"] - Field on the resource that holds the user ID
 * @param {string} [config.idParam="resourceId"] - Request parameter name containing the resource ID
 * @param {string} [config.forbiddenStatus="FORBIDDEN"] - HTTP status for forbidden access
 * @returns {Function} - Legacy better-call middleware
 */
function _requireOwnership(config = {}) {
  const {
    ownerField = "userId",
    idParam = "resourceId",
    forbiddenStatus = "FORBIDDEN",
  } = config;

  return createAuthMiddleware(async (ctx) => {
    const session = ctx.context.session;

    if (!session?.user?.id) {
      throw new APIError("UNAUTHORIZED");
    }

    const userId = ctx.context.session.user.id;
    const resourceId = ctx.params[idParam] || ctx.body[idParam] || ctx.query[idParam];

    if (!resourceId) {
      throw new APIError("BAD_REQUEST", {
        message: `Missing required parameter: ${idParam}`,
      });
    }

    try {
      const resource = await ctx.context.adapter.findOne({
        model: ctx.context.model,
        where: [{ field: "id", value: resourceId }],
      });

      if (!resource) {
        throw new APIError("NOT_FOUND", {
          message: `Resource not found: ${resourceId}`,
        });
      }

      if (resource[ownerField] !== userId) {
        const userRole = ctx.context.session.user.role || "buyer";
        if (userRole !== "admin") {
          throw new APIError(forbiddenStatus, {
            message: `Ownership mismatch. Resource owned by another user.`,
          });
        }
      }

      ctx.request.verifiedResource = resource;
      ctx.request.resourceId = resourceId;

      return resource;
    } catch (error) {
      if (error instanceof APIError) throw error;
      throw new APIError("INTERNAL_SERVER_ERROR", {
        message: "Error checking resource ownership",
      });
    }
  });
}

// Public API exports
export const requireAuth = _requireAuth;
export const requireRole = _requireRole;
export const requireOwnership = _requireOwnership;
export const requireNotBlocked = _requireNotBlocked;

// Alias for backward compatibility / convenience
export { _requireAuth, _requireRole, _requireOwnership, _requireNotBlocked };
