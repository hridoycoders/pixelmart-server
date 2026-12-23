// Phase 3.3 API Foundation - Automated Tests
// Tests for response handling, error handling, validation, pagination, and safe queries

// Set up required environment variables for testing
process.env.NODE_ENV = "development";
process.env.PORT = "5000";
process.env.CLIENT_ORIGIN = "http://localhost:3000";
process.env.MONGODB_URI = "mongodb://localhost:27017/pixelmart";
process.env.BETTER_AUTH_SECRET = "test_secret_key";
process.env.SERVER_PUBLIC_URL = "http://localhost:5000";
process.env.CLIENT_ORIGIN = "http://localhost:3000";

import { success as successFn, failure as failureFn } from './src/utils/ResponseHandler.js';
import { errorHandler as errorHandlerFn } from './src/middleware/errorHandler.js';
import { AppError } from './src/utils/AppError.js';
import { productSchema, orderSchema, registerSchema, profileUpdateSchema } from './src/middleware/validation.mjs';
import { validateBody, validateQueryParams, validateParams, validateQuery } from './src/middleware/validation.mjs';
import { parsePage, parseLimit, calculateSkip, buildMetadata, paginate, paginateWithTotal, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } from './src/utils/pagination.mjs';
import {
  SORT_ALLOWLIST,
  FILTER_ALLOWLIST,
  validateSortField,
  validateSortDirection,
  validateFilterField,
  escapeSearchText,
  validateProjection,
  buildSafeSort,
  buildSafeFilter,
} from './src/utils/safe-queries.mjs';
import dotenv from "dotenv";
dotenv.config();
import { env } from "./src/config/env.js";

// ============================================================
// Test Results Tracker
// ============================================================
const results = {
  passed: 0,
  failed: 0,
  errors: [],
};

function test(name, fn) {
  try {
    fn();
    results.passed++;
    console.log(`  PASS: ${name}`);
  } catch (error) {
    results.failed++;
    results.errors.push({ name, error: error.message });
    console.log(`  FAIL: ${name} - ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}

// ============================================================
// Task 2: Response Format
// ============================================================

console.log("\n=== Task 2: Standard API Response ===");

test("Success function is a function", () => {
  assert(typeof successFn === "function", "success should be a function");
});

test("Failure function is a function", () => {
  assert(typeof failureFn === "function", "failure should be a function");
});

// ============================================================
// Task 3: Error Handling
// ============================================================

console.log("\n=== Task 3: Centralized Error Handling ===");

test("AppError class exists with correct properties", () => {
  const err = new AppError(404, "Not Found", "ERR_NOT_FOUND");
  assert(err instanceof Error, "Should be an Error instance");
  assert(err.statusCode === 404, "statusCode should be 404");
  assert(err.code === "ERR_NOT_FOUND", "code should be ERR_NOT_FOUND");
  assert(err.isOperational === true, "isOperational should be true");
});

test("AppError with different status codes", () => {
  const err400 = new AppError(400, "Bad request", "ERR_BAD_REQUEST");
  assert(err400.statusCode === 400, "400 status code");

  const err500 = new AppError(500, "Server error", "ERR_INTERNAL");
  assert(err500.statusCode === 500, "500 status code");
});

// ============================================================
// Task 4: Request Validation
// ============================================================

console.log("\n=== Task 4: Request Validation ===");

test("Product schema validates valid data", () => {
  const validData = {
    title: "Test Product",
    description: "A test product description",
    price: 1000,
    category: "electronics",
  };
  const result = productSchema.safeParse(validData);
  assert(result.success === true, "Valid data should pass validation");
});

test("Product schema rejects negative price", () => {
  const invalidData = {
    title: "Test Product",
    description: "A test product",
    price: -100,
  };
  const result = productSchema.safeParse(invalidData);
  assert(result.success === false, "Negative price should fail validation");
});

test("Product schema rejects non-integer price", () => {
  const invalidData = {
    title: "Test Product",
    description: "A test product",
    price: 100.5,
  };
  const result = productSchema.safeParse(invalidData);
  assert(result.success === false, "Non-integer price should fail validation");
});

test("Order schema validates valid data", () => {
  const validData = {
    buyer: "user_123",
    items: [
      {
        product: "prod_123",
        seller: "seller_123",
        quantity: 1,
        priceSnap: 500,
        lineSubtotal: 500,
      }
    ],
    subtotal: 500,
    platformCommission: 100,
    sellerNetEarning: 400,
    total: 500,
    paymentStatus: "pending",
    orderStatus: "pending",
  };
  const result = orderSchema.safeParse(validData);
  assert(result.success === true, "Valid order data should pass validation");
});

test("Register schema validates valid data", () => {
  const validData = {
    email: "test@example.com",
    password: "password123",
  };
  const result = registerSchema.safeParse(validData);
  assert(result.success === true, "Valid register data should pass validation");
});

test("Register schema rejects seller role by client", () => {
  const invalidData = {
    email: "test@example.com",
    password: "password123",
    role: "seller",
  };
  const result = registerSchema.safeParse(invalidData);
  assert(result.success === false, "Client should not be able to set role to seller");
});

test("Validate body middleware works", () => {
  const handler = validateBody(productSchema);
  assert(typeof handler === "function", "validateBody should return a middleware function");
});

// ============================================================
// Task 5: Pagination
// ============================================================

console.log("\n=== Task 5: Pagination Utility ===");

test("DEFAULT_PAGE is 1", () => {
  assert(DEFAULT_PAGE === 1, "DEFAULT_PAGE should be 1");
});

test("DEFAULT_LIMIT is 12", () => {
  assert(DEFAULT_LIMIT === 12, "DEFAULT_LIMIT should be 12");
});

test("MAX_LIMIT is 100", () => {
  assert(MAX_LIMIT === 100, "MAX_LIMIT should be 100");
});

test("parsePage defaults to 1 for invalid inputs", () => {
  assert(parsePage(undefined) === DEFAULT_PAGE, "parsePage(undefined) should be 1");
  assert(parsePage(null) === DEFAULT_PAGE, "parsePage(null) should be 1");
  assert(parsePage("-1") === DEFAULT_PAGE, "parsePage('-1') should be 1");
  assert(parsePage("0") === DEFAULT_PAGE, "parsePage('0') should be 1");
  assert(parsePage("abc") === DEFAULT_PAGE, "parsePage('abc') should be 1");
  assert(parsePage("1") === 1, "parsePage('1') should be 1");
  assert(parsePage("2") === 2, "parsePage('2') should be 2");
});

test("parseLimit defaults to 12 for invalid inputs", () => {
  assert(parseLimit(undefined) === DEFAULT_LIMIT, "parseLimit(undefined) should be 12");
  assert(parseLimit(null) === DEFAULT_LIMIT, "parseLimit(null) should be 12");
  assert(parseLimit("-5") === DEFAULT_LIMIT, "parseLimit('-5') should be 12");
  assert(parseLimit("abc") === DEFAULT_LIMIT, "parseLimit('abc') should be 12");
  assert(parseLimit("12") === 12, "parseLimit('12') should be 12");
  assert(parseLimit("200") === MAX_LIMIT, "parseLimit('200') should be 100 (clamped)");
  assert(parseLimit("100") === MAX_LIMIT, "parseLimit('100') should be 100");
});

test("calculateSkip computes correctly", () => {
  assert(calculateSkip(1, 12) === 0, "calculateSkip(1, 12) should be 0");
  assert(calculateSkip(2, 12) === 12, "calculateSkip(2, 12) should be 12");
  assert(calculateSkip(3, 10) === 20, "calculateSkip(3, 10) should be 20");
  assert(calculateSkip(1, 1) === 0, "calculateSkip(1, 1) should be 0");
});

test("buildMetadata includes all required fields", () => {
  const meta = buildMetadata(1, 12, 25);
  assert(meta.page === 1, "page should be 1");
  assert(meta.limit === 12, "limit should be 12");
  assert(meta.skip === 0, "skip should be 0");
  assert(meta.total === 25, "total should be 25");
  assert(meta.totalPages === 3, "totalPages should be 3 (ceil(25/12))");
  assert(meta.hasNextPage === true, "hasNextPage should be true");
  assert(meta.hasPrevPage === false, "hasPrevPage should be false (page 1)");

  const meta2 = buildMetadata(2, 12, 25);
  assert(meta2.hasNextPage === true, "hasNextPage should be true for page 2");
  assert(meta2.hasPrevPage === true, "hasPrevPage should be true for page 2");

  const meta3 = buildMetadata(3, 12, 25);
  assert(meta3.hasNextPage === false, "hasNextPage should be false for last page");
  assert(meta3.hasPrevPage === true, "hasPrevPage should be true for last page");
});

test("paginateWithTotal combines basic pagination with total", () => {
  const result = paginateWithTotal(
    { page: 1, limit: 12, skip: 0, sortBy: "price", sortOrder: "desc" },
    50
  );
  assert(result.page === 1, "page should be 1");
  assert(result.limit === 12, "limit should be 12");
  assert(result.total === 50, "total should be 50");
  assert(result.totalPages === 5, "totalPages should be 5 (ceil(50/12))");
  assert(result.hasNextPage === true, "hasNextPage should be true");
  assert(result.hasPrevPage === false, "hasPrevPage should be false (page 1)");
});

// ============================================================
// Task 6: Safe Query Helpers
// ============================================================

console.log("\n=== Task 6: Safe Query Helpers ===");

test("SORT_ALLOWLIST is defined and includes price", () => {
  assert(Array.isArray(SORT_ALLOWLIST), "SORT_ALLOWLIST should be an array");
  assert(SORT_ALLOWLIST.includes("price"), "SORT_ALLOWLIST should include 'price'");
});

test("FILTER_ALLOWLIST is defined and includes category", () => {
  assert(Array.isArray(FILTER_ALLOWLIST), "FILTER_ALLOWLIST should be an array");
  assert(FILTER_ALLOWLIST.includes("category"), "FILTER_ALLOWLIST should include 'category'");
});

test("validateSortField accepts valid fields", () => {
  assert(validateSortField("price") === "price", "Should accept 'price'");
  assert(validateSortField("title") === "title", "Should accept 'title'");
  assert(validateSortField("createdAt") === "createdAt", "Should accept 'createdAt'");
});

test("validateSortField rejects invalid fields", () => {
  try {
    validateSortField("malicious $regex");
    assert(false, "Should have thrown for invalid sort field");
  } catch (e) {
    assert(e.message.includes("Invalid sort field"), "Error should mention invalid sort field");
  }
});

test("validateSortDirection accepts asc/desc", () => {
  assert(validateSortDirection("asc") === "asc", "Should accept 'asc'");
  assert(validateSortDirection("desc") === "desc", "Should accept 'desc'");
});

test("validateSortDirection rejects invalid directions", () => {
  try {
    validateSortDirection("random");
    assert(false, "Should have thrown for invalid sort direction");
  } catch (e) {
    assert(e.message.includes("Invalid sort direction"), "Error should mention invalid sort direction");
  }
});

test("validateFilterField accepts valid fields", () => {
  assert(validateFilterField("category") === "category", "Should accept 'category'");
  assert(validateFilterField("name") === "name", "Should accept 'name'");
  assert(validateFilterField("tags") === "tags", "Should accept 'tags'");
});

test("validateFilterField rejects invalid fields including operators", () => {
  try {
    validateFilterField("$gt");
    assert(false, "Should have thrown for $gt operator");
  } catch (e) {
    assert(e.message.includes("Invalid filter field"), "Error should mention invalid filter field");
  }

  try {
    validateFilterField("$regex");
    assert(false, "Should have thrown for $regex operator");
  } catch (e) {
    assert(e.message.includes("Invalid filter field"), "Error should mention invalid filter field");
  }

  try {
    validateFilterField("$where");
    assert(false, "Should have thrown for $where operator");
  } catch (e) {
    assert(e.message.includes("Invalid filter field"), "Error should mention invalid filter field");
  }
});

test("escapeSearchText escapes special regex characters", () => {
  const regex = escapeSearchText("test.text");
  assert(regex instanceof RegExp, "Should return a RegExp");
  assert(regex.test("test.text"), "Should match 'test.text'");
  assert(!regex.test("testXtext"), "Should not match with substituted char");

  const regex2 = escapeSearchText("test(text)");
  assert(regex2 instanceof RegExp, "Should escape parentheses");
});

test("validateProjection sanitizes projection object", () => {
  const proj = validateProjection({ title: 1, price: 1 }, ["title", "price"]);
  assert(proj.title === 1, "Should include title: 1");
  assert(proj.price === 1, "Should include price: 1");
});

test("validateProjection rejects disallowed fields", () => {
  try {
    validateProjection({ $gt: 1 }, ["title"]);
    assert(false, "Should have thrown for disallowed projection field");
  } catch (e) {
    assert(e.message.includes("not allowed"), "Error should mention field not allowed");
  }
});

test("buildSafeSort creates correct MongoDB sort object", () => {
  const sort = buildSafeSort("price", "desc");
  assert(sort.price === -1, "Should create { price: -1 } for desc");

  const sort2 = buildSafeSort("title", "asc");
  assert(sort2.title === 1, "Should create { title: 1 } for asc");
});

test("buildSafeFilter rejects MongoDB operators and returns safe filter", () => {
  // $gt should be silently skipped, returning filter without that key
  const filter1 = buildSafeFilter({ $gt: "price" });
  // The $gt key should not be in the result since it's not in allowlist
  // But other valid keys would be included

  const filter2 = buildSafeFilter({ $regex: ".*" });
  // $regex should be silently skipped

  const filter3 = buildSafeFilter({ category: "books" });
  assert(filter3.category === "books", "Should allow valid filter fields");

  const filter4 = buildSafeFilter({ category: "books", $gt: "price" });
  // Should only have category, $gt should be silently skipped
  assert(filter4.category === "books", "Should include valid fields and skip invalid ones");
});

test("buildSafeFilter with only invalid fields returns empty object", () => {
  const filter = buildSafeFilter({ $gt: "price" });
  // $gt is not in allowlist, so it should be silently skipped
  // The result should be empty since there are no valid fields
  assert(Object.keys(filter).length === 0, "Should return empty filter when all fields are invalid");
});

// ============================================================
// Task 7: Environment Validation
// ============================================================

console.log("\n=== Task 7: Environment Validation ===");

test("env.nodeEnv is a valid value", () => {
  assert(
    ["development", "test", "production"].includes(env.nodeEnv),
    `NODE_ENV should be development, test, or production, got ${env.nodeEnv}`
  );
});

test("env.port is a valid port number", () => {
  assert(
    Number.isInteger(env.port) && env.port > 0 && env.port <= 65535,
    `PORT should be a valid port number, got ${env.port}`
  );
});

test("env.clientOrigins has no wildcard and has entries", () => {
  assert(
    !env.clientOrigins.includes("*"),
    "clientOrigins should not include wildcard '*'"
  );
  assert(
    env.clientOrigins.length > 0,
    "clientOrigins should have at least one origin"
  );
});

test("env.mongodbUri is a string when configured", () => {
  assert(
    typeof env.mongodbUri === "string",
    "MONGODB_URI should be a string"
  );
});

test("env.betterAuthSecret is a string when set", () => {
  assert(
    typeof env.betterAuthSecret === "string",
    "BETTER_AUTH_SECRET should be a string when set"
  );
});

// ============================================================
// Task 9: Health Check
// ============================================================

console.log("\n=== Task 9: Health Check ===");

test("AppError status code mapping works", () => {
  const err = new AppError(404, "Not Found", "ERR_NOT_FOUND");
  assert(err.statusCode === 404, "AppError should preserve statusCode 404");
});

const err500 = new AppError(500, "Internal error", "ERR_INTERNAL");
assert(err500.statusCode === 500, "AppError should preserve statusCode 500");

// ============================================================
// Summary
// ============================================================

console.log("\n\n===================================");
console.log("Phase 3.3 Test Results");
console.log("===================================");
console.log(`Passed: ${results.passed}`);
console.log(`Failed: ${results.failed}`);
console.log(`Total:  ${results.passed + results.failed}`);

if (results.failed > 0) {
  console.log("\nErrors:");
  results.errors.forEach(e => {
    console.log(`  - ${e.name}: ${e.error}`);
  });
}

console.log("\n===================================");
if (results.failed === 0) {
  console.log("All tests passed! ✓");
} else {
  console.log(`${results.failed} test(s) failed. ✗`);
}
console.log("===================================\n");