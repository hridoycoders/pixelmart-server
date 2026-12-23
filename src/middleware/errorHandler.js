// Error handler for PixelMart API endpoints.
// Provides consistent error responses and handles various error types.

import { AppError } from "../utils/AppError.js";

// HTTP status codes for specific error types
const ERROR_STATUS_CODES = {
  // Client errors
  UNAUTHORIZED: 401,
  FORBIDDEN: 431, // Not standard but used by some proxies; we'll use 403
  NOT_FOUND: 404,
  BAD_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNPROCESSABLE_ENTITY: 422,

  // Server errors
  INTERNAL_SERVER_ERROR: 500,
};

// AppError status mapping
AppError.statusCodes = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BAD_REQUEST: 400,
  INTERNAL_SERVER_ERROR: 500,
};

/**
 * 404 handler for unmatched routes. Mounted before the error handler.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function notFoundHandler(req, res) {
  res.status(ERROR_STATUS_CODES.NOT_FOUND).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
    code: "ERR_NOT_FOUND",
  });
}

/**
 * Error handler middleware for Express.
 * Provides consistent error responses and handles various error types.
 *
 * @param {Error} error - The error object
 * @param {import('express').Request} req - Express request object
 * @param {import('express').Response} res - Express response object
 * @param {import('express').NextFunction} next - Express next function
 */
export function errorHandler(error, req, res, _next) {
  let statusCode = ERROR_STATUS_CODES.INTERNAL_SERVER_ERROR;
  let code = "ERR_INTERNAL_SERVER_ERROR";
  let message = "Internal server error";

  // Log error for server-side diagnostics (never expose to client)
  if (statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, error);
  }

  // Handle AppError (custom application errors)
  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
  }
  // Handle Mongoose duplicate key error
  else if (error.code === 11000) {
    statusCode = ERROR_STATUS_CODES.BAD_REQUEST;
    code = "ERR_DUPLICATE_KEY";
    message = "Duplicate entry - a record with this value already exists";
  }
  // Handle Mongoose CastObjectId/error (invalid ID format)
  else if (error.name === "CastError") {
    statusCode = ERROR_STATUS_CODES.BAD_REQUEST;
    code = "ERR_INVALID_ID";
    message = "Invalid resource ID format";
  }
  // Handle validation errors
  else if (error.name === "ValidationError") {
    statusCode = ERROR_STATUS_CODES.BAD_REQUEST;
    code = "ERR_VALIDATION";
    // Extract the first validation error message
    const validationErrors = {};
    for (const property of Object.keys(error.errors)) {
      validationErrors[property] = error.errors[property].message;
    }
    message = validationErrors[Object.keys(validationErrors)[0]] ||
      "Validation failed - please check the requested fields";
  }
  // Handle malformed JSON
  else if (error?.type === "entity.parse.failed") {
    statusCode = ERROR_STATUS_CODES.BAD_REQUEST;
    code = "ERR_INVALID_JSON";
    message = "Malformed JSON request body";
  }
  // Handle payload too large
  else if (error?.type === "entity.too.large") {
    statusCode = ERROR_STATUS_CODES.PAYLOAD_TOO_LARGE;
    code = "ERR_PAYLOAD_TOO_LARGE";
    message = "Request body is too large";
  }
  // Handle already sent headers
  else if (res.headersSent) {
    return;
  }

  if (statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, error);
  }

  if (res.headersSent) {
    return;
  }

  res.status(statusCode).json({
    success: false,
    error: message,
    code,
  });
}