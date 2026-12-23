// Task 16 feature tests: seller uploads/product creation, admin role
// management and review moderation reasons.
// Run with: node test-task16-features.mjs
//
// AWS credentials below are OBVIOUSLY FAKE; presigning is computed offline
// (no request is made) and real S3 upload is NOT tested.

process.env.AWS_REGION = "us-east-1";
process.env.AWS_ACCESS_KEY_ID = "AKIATESTTASK160000000";
process.env.AWS_SECRET_ACCESS_KEY = "task16-fake-secret";
process.env.AWS_S3_BUCKET = "pixelmart-task16-private-bucket";

import mongoose from "mongoose";
import { Product } from "./src/models/product.model.js";
import { Category } from "./src/models/category.model.js";
import { Review } from "./src/models/review.model.js";
import { SellerApplication } from "./src/models/sellerApplication.model.js";
import { requireRole, requireNotBlocked } from "./src/middleware/auth.mjs";

const { env } = await import("./src/config/env.js");
const { createUploadUrl, createProduct, setImageStorageForTests } = await import("./src/controllers/product.controller.js");
const { updateUserRole } = await import("./src/controllers/adminManagement.controller.js");
const { moderateAdminReview } = await import("./src/controllers/review.controller.js");

let passed = 0;
let failed = 0;
const failures = [];
let section = "A";

function assert(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    failures.push(`${section}: ${label}`);
    console.log(`FAIL: ${label}`);
  }
}

async function expectError(fn, statusCode, code) {
  try {
    await fn();
    return null;
  } catch (error) {
    if (statusCode !== undefined && error.statusCode !== statusCode) return null;
    if (code !== undefined && error.code !== code) return null;
    return error;
  }
}

function mockReq({ user, body = {}, query = {}, params = {} } = {}) {
  return { user, body, query, params };
}
function mockRes() {
  const res = { statusCode: 200, body: null, status(code) { res.statusCode = code; return res; }, json(payload) { res.body = payload; return res; } };
  return res;
}
async function call(handler, req) {
  const res = mockRes();
  await handler(req, res);
  return res;
}

// ============================================================
// A. GUARDS
// ============================================================
console.log("=== A. Guards ===");

function fakeAuthProvider(user) {
  return { api: { getSession: async () => (user ? { user } : null) } };
}
function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error ?? null));
  });
}
const guardReq = (user) => ({ headers: {}, app: { locals: { betterAuth: fakeAuthProvider(user) } } });

for (const role of ["buyer", "admin"]) {
  assert((await runMiddleware(requireRole("seller"), guardReq({ id: "u_1", role })))?.statusCode === 403, `${role} rejected from seller upload routes with 403`);
}
assert((await runMiddleware(requireNotBlocked(), guardReq({ id: "a_1", role: "admin", isBlocked: true })))?.statusCode === 403, "Blocked admin rejected from privileged actions");

assert(env.storage.isReady === true, "Storage config is ready with test credentials (fake)");

// ============================================================
// B/C require MongoDB
// ============================================================
let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_task16_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_task16_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed tests were NOT run.");
}

if (dbAvailable) {
  const db = mongoose.connection.db;
  const createdUserIds = [];
  try {
    await Product.deleteMany({});
    await Category.deleteMany({});
    await Review.deleteMany({});
    await SellerApplication.deleteMany({});

    async function insertUser(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await db.collection("users").insertOne({
        _id,
        name: "Task16 User",
        email: `task16-${_id}@pixelmart-test.local`,
        role: "buyer",
        isBlocked: false,
        sellerApplication: null,
        createdAt: new Date(),
        ...overrides,
      });
      createdUserIds.push(_id);
      return _id.toString();
    }

    const seller = await insertUser({ name: "Seller", role: "seller" });
    const otherSeller = await insertUser({ name: "Other Seller", role: "seller" });
    const admin = await insertUser({ name: "Admin", role: "admin" });
    const secondAdmin = await insertUser({ name: "Admin Two", role: "admin" });
    const buyer = await insertUser({ name: "Buyer" });

    const category = await Category.create({ name: "Templates", slug: "templates-t16", description: "Templates" });

    // Test-only storage stub for metadata verification (no AWS request).
    setImageStorageForTests({
      getPrivateObjectMetadata: async () => ({ contentLength: 1024, contentType: "image/png", etag: null }),
      deletePrivateObject: async () => ({ deleted: true }),
    });

    // ============================================================
    section = "B";
    console.log("\n=== B. Seller upload and product creation ===");

    let res = await call(createUploadUrl, mockReq({ user: { id: seller, role: "seller" }, body: { fileName: "design-pack.zip", fileType: "zip", fileSize: 1024 * 1024 } }));
    const upload = res.body?.data?.upload;
    assert(res.statusCode === 201 && typeof upload?.uploadUrl === "string" && upload.uploadUrl.includes("X-Amz-Signature"), "Presigned upload URL generated for a valid file");
    assert(upload.objectKey.startsWith(`products/${seller}/`) && upload.objectKey.endsWith(".zip"), "Object key is server-controlled under the seller's prefix");
    assert(upload.expiresInSeconds <= 300, "Upload URL expiry is at most 5 minutes");
    assert(!JSON.stringify(res.body).includes("task16-fake-secret"), "Upload response contains no AWS secret");

    for (const invalidBody of [
      { fileName: "x.exe", fileType: "exe", fileSize: 100 },
      { fileName: "x.zip", fileType: "zip", fileSize: 0 },
      { fileName: "x.zip", fileType: "zip", fileSize: 51 * 1024 * 1024 },
      { fileName: "", fileType: "zip", fileSize: 100 },
      { fileName: "x.zip", fileType: "zip", fileSize: 100, sellerId: "someone" },
    ]) {
      assert((await expectError(() => call(createUploadUrl, mockReq({ user: { id: seller, role: "seller" }, body: invalidBody })), 400, "ERR_VALIDATION")) !== null, `Invalid upload payload rejected (${JSON.stringify(invalidBody).slice(0, 50)}…)`);
    }

    const validProduct = {
      title: "Task16 Product",
      shortDescription: "Short",
      description: "A full product description.",
      price: 12500,
      category: category._id.toString(),
      tags: ["tag1"],
      thumbnailKey: `products/${seller}/images/thumb.png`,
      fileId: upload.objectKey,
      fileType: "zip",
      fileSize: 1024 * 1024,
    };

    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, thumbnailKey: undefined } })), 400, "ERR_THUMBNAIL_REQUIRED")) !== null, "New products require a thumbnail image");

    res = await call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: validProduct }));
    assert(res.statusCode === 201 && res.body.data.product.approvalStatus === "pending", "Seller creates a product that starts pending");
    const createdProduct = await Product.findById(res.body.data.product.id).lean();
    assert(createdProduct.seller === seller && createdProduct.fileId === upload.objectKey, "Product stores the session seller and validated object key");

    assert((await expectError(() => call(createProduct, mockReq({ user: { id: otherSeller, role: "seller" }, body: validProduct })), 400, "ERR_INVALID_FILE_ID")) !== null, "Another seller cannot reuse someone else's file key");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, fileId: "https://evil.example/file.zip" } })), 400, "ERR_INVALID_FILE_ID")) !== null, "URL is rejected as a file reference");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, fileType: "pdf" } })), 400, "ERR_FILE_TYPE_MISMATCH")) !== null, "File type must match the uploaded object");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, category: new mongoose.Types.ObjectId().toString() } })), 400, "ERR_CATEGORY_NOT_FOUND")) !== null, "Unknown category rejected");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, approvalStatus: "approved" } })), 400, "ERR_VALIDATION")) !== null, "Client-supplied approval status rejected");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, seller: "spoofed" } })), 400, "ERR_VALIDATION")) !== null, "Client-supplied seller rejected");
    assert((await expectError(() => call(createProduct, mockReq({ user: { id: seller, role: "seller" }, body: { ...validProduct, discountPrice: 999999 } })), 400, "ERR_VALIDATION")) !== null, "Discount price above price rejected");

    // ============================================================
    section = "C";
    console.log("\n=== C. Admin role management ===");

    assert((await expectError(() => call(updateUserRole, mockReq({ user: { id: admin, role: "admin" }, params: { id: admin }, body: { role: "buyer" } })), 409, "ERR_CANNOT_CHANGE_OWN_ROLE")) !== null, "Admin cannot change their own role (no self-promotion)");
    assert((await expectError(() => call(updateUserRole, mockReq({ user: { id: admin }, params: { id: buyer }, body: { role: "seller" } })), 409, "ERR_APPLICATION_REQUIRED")) !== null, "Buyer cannot become Seller without an approved application");
    assert((await expectError(() => call(updateUserRole, mockReq({ user: { id: admin }, params: { id: buyer }, body: { role: "superadmin" } })), 400, "ERR_VALIDATION")) !== null, "Invalid role value rejected");

    // Approved application unlocks buyer -> seller.
    await SellerApplication.create({ applicant: buyer, storeName: "Buyer Store", storeDescription: "An approved store application.", status: "approved", reviewedBy: admin, reviewedAt: new Date() });
    res = await call(updateUserRole, mockReq({ user: { id: admin }, params: { id: buyer }, body: { role: "seller" } }));
    assert(res.statusCode === 200 && (await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(buyer) })).role === "seller", "Buyer becomes Seller only with an approved application");

    // Last active admin protection.
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(secondAdmin) }, { $set: { isBlocked: true } });
    assert((await expectError(() => call(updateUserRole, mockReq({ user: { id: admin }, params: { id: admin }, body: { role: "buyer" } })), 409, "ERR_CANNOT_CHANGE_OWN_ROLE")) !== null, "Self-demotion blocked even for the last admin");
    // Another admin demotes admin1 while admin2 is blocked -> last active admin
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(secondAdmin) }, { $set: { isBlocked: false } });
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(secondAdmin) }, { $set: { role: "admin" } });
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(admin) }, { $set: { isBlocked: true } });
    assert((await expectError(() => call(updateUserRole, mockReq({ user: { id: secondAdmin }, params: { id: admin }, body: { role: "buyer" } })), 409, "ERR_LAST_ACTIVE_ADMIN")) !== null, "Last active admin cannot be demoted");
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(admin) }, { $set: { isBlocked: false } });

    // Normal promotion of another admin.
    res = await call(updateUserRole, mockReq({ user: { id: admin }, params: { id: secondAdmin }, body: { role: "buyer" } }));
    assert(res.statusCode === 200, "Admin can demote another admin when more than one is active");
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(secondAdmin) }, { $set: { role: "admin" } });

    // ============================================================
    section = "D";
    console.log("\n=== D. Review moderation reason ===");

    const review = await Review.create({ product: new mongoose.Types.ObjectId(), buyer: "buyer_rev", rating: 4, content: "Decent product", moderationStatus: "pending" });

    assert((await expectError(() => call(moderateAdminReview, mockReq({ user: { id: admin, role: "admin" }, params: { reviewId: String(review._id) }, body: { moderationStatus: "rejected" } })), 400, "ERR_VALIDATION")) !== null, "Rejection without a reason is rejected");
    assert((await expectError(() => call(moderateAdminReview, mockReq({ user: { id: admin, role: "admin" }, params: { reviewId: String(review._id) }, body: { moderationStatus: "pending", reason: "x" } })), 400, "ERR_VALIDATION")) !== null, "Hiding with a too-short reason is rejected");

    res = await call(moderateAdminReview, mockReq({ user: { id: admin, role: "admin" }, params: { reviewId: String(review._id) }, body: { moderationStatus: "rejected", reason: "Contains abusive language" } }));
    const moderated = await Review.findById(review._id).lean();
    assert(
      res.body.data.review.moderationReason === "Contains abusive language" &&
        moderated.moderationReason === "Contains abusive language" &&
        moderated.moderatedBy === admin &&
        moderated.moderatedAt instanceof Date,
      "Moderation reason, moderator and timestamp are persisted"
    );

    res = await call(moderateAdminReview, mockReq({ user: { id: admin, role: "admin" }, params: { reviewId: String(review._id) }, body: { moderationStatus: "approved" } }));
    assert(res.statusCode === 200, "Approval without a reason is allowed");

    await Product.deleteMany({});
    await Category.deleteMany({});
    await Review.deleteMany({});
    await SellerApplication.deleteMany({});
  } finally {
    await Product.deleteMany({}).catch(() => {});
    await Category.deleteMany({}).catch(() => {});
    await Review.deleteMany({}).catch(() => {});
    await SellerApplication.deleteMany({}).catch(() => {});
    await db.collection("users").deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Task 16 feature test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available.");
}
console.log("Note: no real S3 upload was performed (fake credentials, offline presigning only).");
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
