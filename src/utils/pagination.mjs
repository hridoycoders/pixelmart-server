// Pagination utility for PixelMart API endpoints.
// Provides consistent pagination helpers with safe integer handling.

/**
 * Default pagination values
 */
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 100;

/**
 * Parse and validate a page number from a string.
 * Returns 1 if invalid or not provided.
 *
 * @param {string} pageStr - The page string from query params
 * @returns {number} - Validated page number (minimum 1)
 */
function parsePage(pageStr) {
  const page = Number(pageStr);
  if (!Number.isInteger(page) || page < 1) return DEFAULT_PAGE;
  return page;
}

/**
 * Parse and validate a limit number from a string.
 * Clamps to MAX_LIMIT if above, returns DEFAULT_LIMIT if invalid.
 *
 * @param {string} limitStr - The limit string from query params
 * @returns {number} - Validated and clamped limit number
 */
function parseLimit(limitStr) {
  const limit = Number(limitStr);
  if (!Number.isInteger(limit) || limit < 1) return DEFAULT_LIMIT;
  return Math.min(limit, MAX_LIMIT);
}

/**
 * Parse sortBy field from query string with allowlist validation.
 * Defaults to "createdAt" if invalid or not provided.
 *
 * @param {string} sortByStr - The sortBy string from query params
 * @param {string[]} allowlist - Allowed sort field names
 * @param {string} defaultField - Default sort field
 * @returns {string} - Validated sort field name
 */
function parseSortBy(sortByStr, allowlist, defaultField = "createdAt") {
  if (!sortByStr || !allowlist.includes(sortByStr)) return defaultField;
  return sortByStr;
}

/**
 * Parse sort direction from query string.
 * Returns "asc" or "desc" based on valid input.
 *
 * @param {string} sortOrderStr - The sortOrder string from query params
 * @returns {string} - "asc" or "desc"
 */
function parseSortOrder(sortOrderStr) {
  if (sortOrderStr === "asc" || sortOrderStr === "desc") return sortOrderStr;
  return "desc";
}

/**
 * Generate MongoDB-style skip value from page and limit.
 * skip = (page - 1) * limit
 *
 * @param {number} page - Current page number (1-based)
 * @param {number} limit - Items per page
 * @returns {number} - Number of documents to skip
 */
function calculateSkip(page, limit) {
  return (page - 1) * limit;
}

/**
 * Build pagination metadata object.
 *
 * @param {number} page - Current page number
 * @param {number} limit - Items per page
 * @param {number} total - Total number of documents
 * @returns {object} - Pagination metadata
 */
function buildMetadata(page, limit, total) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    skip: calculateSkip(page, limit),
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}

/**
 * Validate that a sort field is in the allowlist.
 * Throws an error if the field is not allowed.
 *
 * @param {string} sortField - The sort field to validate
 * @param {string[]} allowlist - Allowed sort field names
 * @throws {Error} - If sortField is not in allowlist
 */
function validateSortField(sortField, allowlist) {
  if (!allowlist.includes(sortField)) {
    throw new Error(`Invalid sort field: "${sortField}". Allowed fields: ${allowlist.join(", ")}`);
  }
}

/**
 * Validate sort direction.
 *
 * @param {string} sortOrder - The sort direction to validate
 * @param {string[]} allowedDirections - Allowed direction values
 * @throws {Error} - If sortOrder is not in allowedDirections
 */
function validateSortDirection(sortOrder, allowedDirections = ["asc", "desc"]) {
  if (!allowedDirections.includes(sortOrder)) {
    throw new Error(`Invalid sort direction: "${sortOrder}". Allowed directions: ${allowedDirections.join(", ")}`);
  }
}

/**
 * Main pagination helper that processes query parameters and returns pagination info.
 * Designed to be used in Express route handlers.
 *
 * @param {object} options - Configuration options
 * @param {import('express').Request} options.req - Express request object
 * @param {string[]} options.sortAllowlist - Allowed sort fields
 * @param {object} [options.query] - Optional query object (defaults to req.query)
 * @returns {object} - Pagination result with meta and options
 */
function paginate({ req, sortAllowlist }) {
  const query = options.req?.query || {};

  const page = parsePage(query.page || "");
  const limit = parseLimit(query.limit || "");
  const sortBy = parseSortBy(query.sortBy, sortAllowlist || ["createdAt"]);
  const sortOrder = parseSortOrder(query.sortOrder);

  // Validate sort field and direction if allowlist provided
  if (sortAllowlist) {
    validateSortField(sortBy, sortAllowlist);
    validateSortDirection(sortOrder);
  }

  // We don't have total count here - that's determined by the actual query
  // The caller should provide total or we return meta without total
  return {
    page,
    limit,
    skip: calculateSkip(page, limit),
    sortBy,
    sortOrder,
    // total and totalPages will be added by the caller when they know the total
  };
}

/**
 * Complete pagination with total count.
 * Adds total and totalPages to the basic pagination result.
 *
 * @param {object} result - Result from paginate()
 * @param {number} result.total - Total number of documents
 * @returns {object} - Complete pagination result with metadata
 */
function paginateWithTotal(result, total) {
  const page = result.page;
  const limit = result.limit;
  const metadata = buildMetadata(page, limit, total);
  return {
    ...result,
    ...metadata,
  };
}

export {
  parsePage,
  parseLimit,
  parseSortBy,
  parseSortOrder,
  calculateSkip,
  buildMetadata,
  validateSortField,
  validateSortDirection,
  paginate,
  paginateWithTotal,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
};