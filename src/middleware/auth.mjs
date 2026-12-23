// Authentication and authorization middleware for PixelMart Phase 3.2
// Uses Better Auth's built-in session verification via createAuthMiddleware.
// All middleware must be used after express.json() and CORS configuration.

import { createAuthMiddleware } from "@better-auth/core/api";
import { APIError } from "@better-auth/core/error";

// Valid role strings supported by the application
const VALID_ROLES = ["buyer", "seller", "admin"];

/**
 * Wraps an Express handler with Better Auth session verification.
 * Fetches the session from the request and attaches the verified user.
 * Rejects unauthenticated requests with HTTP 401.
 *
 * @param {import('express').RequestHandler} handler - The Express handler to wrap
 * @returns {import('express').RequestHandler} - Wrapped handler
 */
function _requireAuth(handler) {
  return createAuthMiddleware(async (ctx) => {
    const session = ctx.context.session;

    // If no session, throw UNAUTHORIZED (401)
    if (!session?.user?.id) {
      throw new APIError("UNAUTHORIZED");
    }

    // Attach the verified user to the request context
    ctx.request.user = {
      id: session.user.id,
      role: session.user.role || "buyer",
      isBlocked: session.user.isBlocked ?? false,
    };

    return handler(ctx.request, ctx.response, ctx.next);
  });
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

  return createAuthMiddleware(async (ctx) => {
    const session = ctx.context.session;

    if (!session?.user?.id) {
      throw new APIError("UNAUTHORIZED");
    }

    const userRole = ctx.context.session.user.role || "buyer";

    // Check if the user's role is in the allowed list
    const hasValidRole = validInputRoles.some((r) => r === userRole);

    if (!hasValidRole) {
      throw new APIError("FORBIDDEN", {
        message: `Insufficient role. Required: [${validInputRoles.join(", ")}], Got: ${userRole}`,
      });
    }

    // Attach the user role to the request for downstream use
    ctx.request.userRole = userRole;

    return handler(ctx.request, ctx.response, ctx.next);
  });
}

/**
 * Middleware that verifies the authenticated user owns a resource.
 * Resource ownership is represented by a Better Auth string user ID.
 *
 * @param {object} config - Configuration object
 * @param {string} [config.ownerField="userId"] - Field on the resource that holds the user ID
 * @param {string} [config.idParam="resourceId"] - Request parameter name containing the resource ID
 * @param {string} [config.forbiddenStatus="FORBIDDEN"] - HTTP status for forbidden access
 * @returns {import('express').RequestHandler} - Express middleware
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

    // Get the resource ID from the request
    const resourceId = ctx.params[idParam] || ctx.body[idParam] || ctx.query[idParam];

    if (!resourceId) {
      throw new APIError("BAD_REQUEST", {
        message: `Missing required parameter: ${idParam}`,
      });
    }

    // Find the resource by ID using the adapter
    try {
      const resource = await ctx.context.adapter.findOne({
        model: ctx.context.model,
        where: [
          {
            field: "id",
            value: resourceId,
          },
        ],
      });

      if (!resource) {
        throw new APIError("NOT_FOUND", {
          message: `Resource not found: ${resourceId}`,
        });
      }

      // Check ownership - compare the owner field with the verified user ID
      if (resource[ownerField] !== userId) {
        const userRole = ctx.context.session.user.role || "buyer";
        if (userRole !== "admin") {
          throw new APIError(forbiddenStatus, {
            message: `Ownership mismatch. Resource owned by another user.`,
          });
        }
      }

      // Attach the verified resource to the request
      ctx.request.verifiedResource = resource;
      ctx.request.resourceId = resourceId;

      return handler(ctx.request, ctx.response, ctx.next);
    } catch (error) {
      if (error instanceof APIError) throw error;
      throw new APIError("INTERNAL_SERVER_ERROR", {
        message: "Error checking resource ownership",
      });
    }
  });
}

/**
 * Middleware that checks if the authenticated user is blocked.
 * A blocked account must not access protected application routes.
 * The check uses the verified database-backed user information.
 * Does not trust client-supplied isBlocked values.
 *
 * @param {object} [config={}] - Configuration object
 * @param {string} [config.forbiddenStatus="FORBIDDEN"] - HTTP status for blocked access
 * @param {string} [config.errorMessage="Account is blocked"] - Custom error message
 * @returns {import('express').RequestHandler} - Express middleware
 */
function _requireNotBlocked(config = {}) {
  const {
    forbiddenStatus = "FORBIDDEN",
    errorMessage = "Account is blocked",
  } = config;

  return createAuthMiddleware(async (ctx) => {
    const session = ctx.context.session;

    if (!session?.user?.id) {
      throw new APIError("UNAUTHORIZED");
    }

    if (ctx.context.session.user.isBlocked === true) {
      throw new APIError(forbiddenStatus, {
        message: errorMessage,
      });
    }

    return handler(ctx.request, ctx.response, ctx.next);
  });
}

// Public API exports
export const requireAuth = _requireAuth;
export const requireRole = _requireRole;
export const requireOwnership = _requireOwnership;
export const requireNotBlocked = _requireNotBlocked;

// Alias for backward compatibility / convenience
export { _requireAuth, _requireRole, _requireOwnership, _requireNotBlocked };
