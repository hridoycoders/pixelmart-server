// Response handler for PixelMart API endpoints.
// Provides consistent success and failure response formats.

/**
 * Send a successful JSON response.
 *
 * @param {import('express').Response} res - Express response object
 * @param {number} statusCode - HTTP status code (default: 200)
 * @param {object} data - Response data payload
 * @param {object|string|null} meta - Optional metadata (defaults to null)
 * @param {string} message - Optional success message (defaults to "Request successful")
 * @returns {import('express').Response} - The response object
 */
function success(res, statusCode, data, meta, message) {
  if (typeof statusCode === "object") {
    message = statusCode.message;
    meta = statusCode.meta;
    data = statusCode.data;
    statusCode = statusCode.statusCode || 200;
  }

  res.status(statusCode).json({
    success: true,
    message: message || "Request successful",
    data: data || {},
    meta: meta !== undefined ? meta : null,
  });
}

/**
 * Send a failure JSON response.
 *
 * @param {import('express').Response} res - Express response object
 * @param {number} statusCode - HTTP status code (default: 400)
 * @param {string|object} message - Error message or object
 * @param {object|array|null} errors - Validation errors or null
 * @returns {import('express').Response} - The response object
 */
function failure(res, statusCode, message, errors) {
  if (typeof statusCode === "object") {
    errors = message;
    message = statusCode.message || "Request failed";
    statusCode = statusCode.statusCode || 400;
  }

  res.status(statusCode).json({
    success: false,
    message: message || "Request failed",
    errors: errors !== undefined ? errors : null,
  });
}

// Export both functions
export { success, failure };
