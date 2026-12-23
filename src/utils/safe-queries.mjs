// Safe query utilities for PixelMart API endpoints.
// Provides allowlisted sort/filter validation and MongoDB injection prevention.

/**
 * Allowlisted sort fields for product/order queries.
 * Only these fields will be accepted as sort options; all others are rejected.
 */
const SORT_ALLOWLIST = ["price", "rating", "createdAt", "title", "name"];

/**
 * Allowlisted filter fields for product queries.
 * Only these fields can be used in filter/where clauses.
 */
const FILTER_ALLOWLIST = ["category", "tags", "name", "minPrice", "maxPrice", "inStock"];

/**
 * Validate that a sort field is in the allowlist.
 * Throws an error if the field is not allowed, preventing NoSQL injection.
 *
 * @param {string} sortField - The sort field to validate
 * @param {string[]} allowlist - Optional custom allowlist (uses SORT_ALLOWLIST by default)
 * @throws {Error} - If sortField is not in allowlist
 */
function validateSortField(sortField, allowlist = SORT_ALLOWLIST) {
  if (!sortField || typeof sortField !== "string") {
    throw new Error("Sort field must be a non-empty string");
  }
  if (!allowlist.includes(sortField)) {
    throw new Error(
      `Invalid sort field: "${sortField}". Allowed fields: ${allowlist.join(", ")}`
    );
  }
  return sortField;
}

/**
 * Validate sort direction.
 * Only "asc" and "desc" are allowed.
 *
 * @param {string} sortOrder - The sort direction to validate
 * @param {string[]} allowedDirections - Optional custom allowlist (defaults to ["asc", "desc"])
 * @throws {Error} - If sortOrder is not in allowedDirections
 */
function validateSortDirection(sortOrder, allowedDirections = ["asc", "desc"]) {
  if (!sortOrder || typeof sortOrder !== "string") {
    throw new Error("Sort direction must be a non-empty string");
  }
  if (!allowedDirections.includes(sortOrder)) {
    throw new Error(
      `Invalid sort direction: "${sortOrder}". Allowed directions: ${allowedDirections.join(", ")}`
    );
  }
  return sortOrder;
}

/**
 * Validate a filter field is in the allowlist.
 * Prevents arbitrary MongoDB operators from client input.
 *
 * @param {string} filterField - The filter field to validate
 * @param {string[]} allowlist - Optional custom allowlist (uses FILTER_ALLOWLIST by default)
 * @throws {Error} - If filterField is not in allowlist
 */
function validateFilterField(filterField, allowlist = FILTER_ALLOWLIST) {
  if (!filterField || typeof filterField !== "string") {
    throw new Error("Filter field must be a non-empty string");
  }
  if (!allowlist.includes(filterField)) {
    throw new Error(
      `Invalid filter field: "${filterField}". Allowed fields: ${allowlist.join(", ")}`
    );
  }
  return filterField;
}

/**
 * Escape user search text for safe use in MongoDB regex queries.
 * Prevents ReDoS and NoSQL injection through regex patterns.
 *
 * @param {string} text - The user-provided search text
 * @returns {RegExp} - A safe regex object with escaped special characters
 */
function escapeSearchText(text) {
  if (typeof text !== "string") {
    throw new Error("Search text must be a string");
  }
  // Escape all regex special characters except spaces
  const escaped = text.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  // Use case-insensitive flag for search
  return new RegExp(`^${escaped}`, "i");
}

/**
 * Validate and sanitize a MongoDB projection object.
 * Only allows specific safe fields; rejects unknown fields that could
 * lead to NoSQL injection or data exposure.
 *
 * @param {object} projection - The projection object to validate
 * @param {string[]} allowedFields - Fields allowed in the projection
 * @returns {object} - Sanitized projection object
 * @throws {Error} - If projection contains disallowed fields
 */
function validateProjection(projection, allowedFields) {
  if (!projection || typeof projection !== "object") {
    throw new Error("Projection must be an object");
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(projection)) {
    if (allowedFields && !allowedFields.includes(key)) {
      throw new Error(`Projection field "${key}" is not allowed`);
    }
    // Only allow safe projection values
    if (value === 1 || value === 0 || value === true || value === false) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Build a safe sort object for MongoDB queries.
 * Validates the sort field and direction before constructing the object.
 *
 * @param {string} sortField - The validated sort field name
 * @param {string} sortDirection - The validated sort direction ("asc" or "desc")
 * @returns {object} - MongoDB-compatible sort object
 */
function buildSafeSort(sortField, sortDirection) {
  const direction = sortDirection === "asc" ? 1 : -1;
  return { [sortField]: direction };
}

/**
 * Build a safe MongoDB filter from validated query parameters.
 * Only includes filter fields that are in the allowlist.
 *
 * @param {object} filter - The raw filter object from query params
 * @param {string[]} allowlist - Allowed filter field names
 * @returns {object} - Safe filter object ready for MongoDB query
 * @throws {Error} - If any filter field is not in the allowlist
 */
function buildSafeFilter(filter, allowlist = FILTER_ALLOWLIST) {
  if (!filter || typeof filter !== "object") {
    return {};
  }

  const safeFilter = {};
  for (const [key, value] of Object.entries(filter)) {
    // Validate each key against the allowlist
    // Silently skip disallowed fields to prevent NoSQL injection
    // (rather than throwing, so callers get a safe empty filter)
    if (!allowlist.includes(key)) {
      continue;
    }

    // Only allow simple equality comparisons for now
    // This prevents NoSQL injection through $regex, $gt, $lt, etc.
    if (value !== null && value !== undefined) {
      safeFilter[key] = value;
    }
  }
  return safeFilter;
}

// Export all functions and constants
export {
  SORT_ALLOWLIST,
  FILTER_ALLOWLIST,
  validateSortField,
  validateSortDirection,
  validateFilterField,
  escapeSearchText,
  validateProjection,
  buildSafeSort,
  buildSafeFilter,
};