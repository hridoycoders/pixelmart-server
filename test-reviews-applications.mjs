// Reviews management + seller application tests for PixelMart Phase 6 Task 14.
// Run with: node test-reviews-applications.mjs
//
// Section A: authorization guards (mocked Better Auth API) - no database.
// Section B: reviews against a real MongoDB (controller level).
// Section C: seller applications against a real MongoDB (controller level).
// Section D: end-to-end role change over real HTTP + real Better Auth session.
//
// Safe cleanup: only documents created by this test are deleted.

import mongoose from "mongoose";
import { Review } from "./src/models/review.model.js";
import { SellerApplication } from "./src/models/sellerApplication.model.js";
import { Product } from "./src/models/product.model.js";
import { Order } from "./src/models/order.model.js";
import { requireAuth, requireRole, requireNotBlocked } from "./src/middleware/auth.mjs";

const { env } = await import("./src/config/env.js");
const reviewController = await import("./src/controllers/review.controller.js");
const applicationController = await import("./src/controllers/sellerApplication.controller.js");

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
// A. AUTHORIZATION GUARDS (mocked Better Auth API)
// ============================================================
console.log("=== A. Authorization guards ===");

function fakeAuthProvider(user) {
  return { api: { getSession: async () => (user ? { user } : null) } };
}
function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error ?? null));
  });
}
const guardReq = (user) => ({ headers: {}, app: { locals: { betterAuth: fakeAuthProvider(user) } } });

assert((await runMiddleware(requireAuth(), guardReq(null)))?.statusCode === 401, "Unauthenticated request rejected with 401");

for (const role of ["seller", "admin"]) {
  const error = await runMiddleware(requireRole("buyer"), guardReq({ id: "u_1", role }));
  assert(error?.statusCode === 403, `${role} rejected from Buyer-only review routes with 403`);
}
for (const role of ["buyer", "seller"]) {
  const error = await runMiddleware(requireRole("admin"), guardReq({ id: "u_1", role }));
  assert(error?.statusCode === 403, `${role} rejected from Admin moderation routes with 403`);
}
assert((await runMiddleware(requireRole("buyer"), guardReq({ id: "b_1", role: "buyer" }))) === null, "Buyer passes the buyer guard");
assert((await runMiddleware(requireRole("admin"), guardReq({ id: "a_1", role: "admin" }))) === null, "Admin passes the admin guard");
assert((await runMiddleware(requireNotBlocked(), guardReq({ id: "b_1", role: "buyer", isBlocked: true })))?.statusCode === 403, "Blocked buyer rejected");

// ============================================================
// B/C/D require MongoDB
// ============================================================
let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_reviews_applications_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_reviews_applications_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed tests were NOT run.");
}

if (dbAvailable) {
  const db = mongoose.connection.db;
  const createdUserIds = [];
  try {
    await Review.deleteMany({});
    await SellerApplication.deleteMany({});
    await Product.deleteMany({});
    await Order.deleteMany({});

    // ---- Shared fixtures ----
    async function insertUser(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await db.collection("users").insertOne({
        _id,
        name: "Test Buyer",
        email: `task14-${_id}@pixelmart-test.local`,
        role: "buyer",
        isBlocked: false,
        sellerApplication: null,
        ...overrides,
      });
      createdUserIds.push(_id);
      return _id.toString();
    }

    const productId = new mongoose.Types.ObjectId();
    await Product.collection.insertOne({
      _id: productId,
      seller: "seller_reviews",
      title: "Reviewed Product",
      shortDescription: "Reviewed product",
      description: "Reviewed product description",
      price: 10000,
      category: new mongoose.Types.ObjectId(),
      tags: [],
      thumbnail: "/placeholder-thumbnail.svg",
      fileId: "products/review/file.pdf",
      fileType: "pdf",
      approvalStatus: "approved",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    async function insertOrder({ buyer, paymentStatus = "completed", product = productId }) {
      await Order.collection.insertOne({
        _id: new mongoose.Types.ObjectId(),
        buyer,
        items: [{ product, seller: "seller_reviews", quantity: 1, priceSnap: 10000, lineSubtotal: 10000 }],
        sellerAllocations: [{ sellerId: "seller_reviews", sellerSubtotal: 10000, allocatedCommission: 1000, sellerNetEarning: 9000 }],
        subtotal: 10000,
        platformCommission: 1000,
        sellerNetEarning: 9000,
        total: 10000,
        paymentStatus,
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    // ============================================================
    section = "B";
    console.log("\n=== B. Reviews against MongoDB ===");

    const buyerA = await insertUser({ name: "Alice Anderson" });
    const buyerB = await insertUser({ name: "Bob Brown" });
    const adminId = await insertUser({ name: "Admin User", role: "admin" });
    await insertOrder({ buyer: buyerA });

    // Buyer without completed purchase
    assert(
      (await expectError(() => call(reviewController.createBuyerReview, mockReq({ user: { id: buyerB, role: "buyer" }, body: { productId: productId.toString(), rating: 5, content: "Great product" } })), 403, "ERR_PURCHASE_REQUIRED")) !== null,
      "Buyer without a completed purchase cannot review (403)"
    );

    // Pending payment
    const pendingBuyer = await insertUser({});
    await insertOrder({ buyer: pendingBuyer, paymentStatus: "pending" });
    assert(
      (await expectError(() => call(reviewController.createBuyerReview, mockReq({ user: { id: pendingBuyer, role: "buyer" }, body: { productId: productId.toString(), rating: 4, content: "Pending payment" } })), 403, "ERR_PURCHASE_REQUIRED")) !== null,
      "Buyer with pending payment cannot review (403)"
    );

    // Content validation
    for (const invalidBody of [
      { productId: productId.toString(), rating: 5, content: "" },
      { productId: productId.toString(), rating: 0, content: "Valid content" },
      { productId: productId.toString(), rating: 6, content: "Valid content" },
      { productId: productId.toString(), rating: 5, content: "x".repeat(1001) },
      { productId: "invalid", rating: 5, content: "Valid content" },
      { productId: productId.toString(), rating: 5, content: "Valid content", buyerId: "spoofed" },
    ]) {
      assert(
        (await expectError(() => call(reviewController.createBuyerReview, mockReq({ user: { id: buyerA, role: "buyer" }, body: invalidBody })), 400, "ERR_VALIDATION")) !== null,
        `Invalid review payload rejected (${JSON.stringify(invalidBody).slice(0, 60)}…)`
      );
    }

    // Create valid review
    const created = await call(reviewController.createBuyerReview, mockReq({ user: { id: buyerA, role: "buyer" }, body: { productId: productId.toString(), rating: 5, content: "Excellent digital product" } }));
    assert(created.statusCode === 201 && created.body.data.review.moderationStatus === "pending" && created.body.data.review.verifiedPurchase === true, "Verified buyer creates a pending review (201)");
    const reviewAId = created.body.data.review.id;

    // Duplicate review
    assert(
      (await expectError(() => call(reviewController.createBuyerReview, mockReq({ user: { id: buyerA, role: "buyer" }, body: { productId: productId.toString(), rating: 3, content: "Second review" } })), 409, "ERR_REVIEW_EXISTS")) !== null,
      "Duplicate review rejected (409)"
    );

    // Public list hides pending reviews
    let res = await call(reviewController.listProductReviews, mockReq({ params: { productId: productId.toString() }, query: {} }));
    assert(res.body.data.reviews.length === 0 && res.body.data.summary.reviewCount === 0, "Pending reviews are not public");

    // Admin moderation: approve review A, add second buyer review and approve with lower rating
    await call(reviewController.moderateAdminReview, mockReq({ user: { id: adminId, role: "admin" }, params: { reviewId: reviewAId }, body: { moderationStatus: "approved" } }));
    await insertOrder({ buyer: buyerB });
    const reviewB = await call(reviewController.createBuyerReview, mockReq({ user: { id: buyerB, role: "buyer" }, body: { productId: productId.toString(), rating: 3, content: "Decent product" } }));
    await call(reviewController.moderateAdminReview, mockReq({ user: { id: adminId, role: "admin" }, params: { reviewId: reviewB.body.data.review.id }, body: { moderationStatus: "approved" } }));
    // A pending third review that must not affect the summary
    const buyerC = await insertUser({ name: "Carol Clark" });
    await insertOrder({ buyer: buyerC });
    await call(reviewController.createBuyerReview, mockReq({ user: { id: buyerC, role: "buyer" }, body: { productId: productId.toString(), rating: 1, content: "Unmoderated" } }));

    res = await call(reviewController.listProductReviews, mockReq({ params: { productId: productId.toString() }, query: {} }));
    assert(
      res.body.data.summary.reviewCount === 2 && res.body.data.summary.averageRating === 4,
      "Average rating and count derive only from approved reviews ((5+3)/2 = 4)"
    );
    assert(
      res.body.data.reviews.every((review) => !("buyer" in review) && !("buyerId" in review)) &&
        res.body.data.reviews.some((review) => review.author === "Alice A.") &&
        res.body.data.reviews.some((review) => review.author === "Bob B."),
      "Public reviews expose safe author labels only (no buyer IDs)"
    );

    // Buyer cannot edit/delete another buyer's review
    assert(
      (await expectError(() => call(reviewController.updateBuyerReview, mockReq({ user: { id: buyerB, role: "buyer" }, params: { reviewId: reviewAId }, body: { rating: 1 } })), 403, "ERR_REVIEW_FORBIDDEN")) !== null,
      "Buyer cannot edit another buyer's review (403)"
    );
    assert(
      (await expectError(() => call(reviewController.deleteBuyerReview, mockReq({ user: { id: buyerB, role: "buyer" }, params: { reviewId: reviewAId } })), 403, "ERR_REVIEW_FORBIDDEN")) !== null,
      "Buyer cannot delete another buyer's review (403)"
    );

    // Buyer can edit own review; edited review returns to moderation
    res = await call(reviewController.updateBuyerReview, mockReq({ user: { id: buyerA, role: "buyer" }, params: { reviewId: reviewAId }, body: { content: "Updated review text" } }));
    assert(res.body.data.review.moderationStatus === "pending", "Edited review returns to pending moderation");

    // Buyer can delete own review
    res = await call(reviewController.deleteBuyerReview, mockReq({ user: { id: buyerA, role: "buyer" }, params: { reviewId: reviewAId } }));
    assert(res.statusCode === 200 && (await Review.findById(reviewAId)) === null, "Buyer can delete their own review");

    // Admin listing with moderation filter
    res = await call(reviewController.listAdminReviews, mockReq({ user: { id: adminId, role: "admin" }, query: { moderationStatus: "pending" } }));
    assert(res.body.data.reviews.every((review) => review.moderationStatus === "pending") && res.body.meta.total >= 1, "Admin review listing filters by moderation status");

    // ============================================================
    section = "C";
    console.log("\n=== C. Seller applications against MongoDB ===");

    const applicantId = await insertUser({ name: "Applicant One" });
    const otherBuyerId = await insertUser({ name: "Other Buyer" });

    // Create application
    res = await call(applicationController.createSellerApplication, mockReq({ user: { id: applicantId, role: "buyer" }, body: { storeName: "Applicant Store", storeDescription: "We sell quality digital goods." } }));
    assert(res.statusCode === 201 && res.body.data.application.status === "pending", "Buyer submits a pending seller application");
    const applicationId = res.body.data.application.id;

    // Duplicate pending
    assert(
      (await expectError(() => call(applicationController.createSellerApplication, mockReq({ user: { id: applicantId, role: "buyer" }, body: { storeName: "Second Store", storeDescription: "Duplicate pending application." } })), 409, "ERR_APPLICATION_PENDING")) !== null,
      "Duplicate pending application rejected (409)"
    );

    // My application
    res = await call(applicationController.getMySellerApplication, mockReq({ user: { id: applicantId, role: "buyer" } }));
    assert(res.body.data.application?.id === applicationId && res.body.data.application?.status === "pending", "Buyer retrieves their own application status");

    // Admin listing includes applicant info
    res = await call(applicationController.listSellerApplications, mockReq({ user: { id: adminId, role: "admin" }, query: { status: "pending" } }));
    const listed = res.body.data.applications.find((application) => application.id === applicationId);
    assert(listed?.applicant?.name === "Applicant One", "Admin listing shows the applicant store application");

    // Concurrent approval: exactly one wins
    const [approve1, approve2] = await Promise.allSettled([
      call(applicationController.approveSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId } })),
      call(applicationController.approveSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId } })),
    ]);
    const approveFailures = [approve1, approve2].filter((r) => r.status === "rejected").map((r) => r.reason?.code);
    assert(
      [approve1, approve2].filter((r) => r.status === "fulfilled").length === 1,
      "Concurrent approvals: exactly one succeeds"
    );
    assert(approveFailures.every((code) => code === "ERR_APPLICATION_ALREADY_REVIEWED"), "Concurrent approval loser gets a safe 409");

    // Role granted correctly
    const applicantDoc = await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(applicantId) });
    assert(applicantDoc.role === "seller" && applicantDoc.sellerApplication === "approved", "Approval promotes the applicant to Seller");

    // Rejection does not grant role
    res = await call(applicationController.createSellerApplication, mockReq({ user: { id: otherBuyerId, role: "buyer" }, body: { storeName: "Other Store", storeDescription: "Another application to reject." } }));
    const rejectApplicationId = res.body.data.application.id;
    res = await call(applicationController.rejectSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId: rejectApplicationId }, body: { action: "reject", rejectionReason: "Store description incomplete" } }));
    assert(res.body.data.application.status === "rejected" && res.body.data.application.rejectionReason === "Store description incomplete", "Admin rejects with a stored reason");
    const rejectedDoc = await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(otherBuyerId) });
    assert(rejectedDoc.role === "buyer", "Rejection does NOT grant Seller role");

    // Rejection requires a reason
    const resubmit = await call(applicationController.createSellerApplication, mockReq({ user: { id: otherBuyerId, role: "buyer" }, body: { storeName: "Other Store Again", storeDescription: "Resubmission after rejection." } }));
    assert(resubmit.statusCode === 201, "Buyer may resubmit after a rejection");
    assert(
      (await expectError(() => call(applicationController.rejectSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId: resubmit.body.data.application.id }, body: { action: "reject" } })), 400, "ERR_VALIDATION")) !== null,
      "Rejection without a reason rejected (400)"
    );

    // Existing admin cannot be overwritten by approval
    const adminApplicantId = await insertUser({ role: "admin", name: "Admin Applicant" });
    const adminApp = await call(applicationController.createSellerApplication, mockReq({ user: { id: adminApplicantId, role: "buyer" }, body: { storeName: "Admin Store", storeDescription: "An admin applying for a store." } }));
    res = await call(applicationController.approveSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId: adminApp.body.data.application.id } }));
    const adminApplicantDoc = await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(adminApplicantId) });
    assert(adminApplicantDoc.role === "admin" && res.body.data.roleGranted === false, "Approval never overwrites an existing admin role");

    // Invalid application IDs
    assert((await expectError(() => call(applicationController.approveSellerApplication, mockReq({ user: { id: adminId, role: "admin" }, params: { applicationId: "bad-id" } })), 400, "ERR_INVALID_APPLICATION_ID")) !== null, "Invalid application ID rejected (400)");

    // ============================================================
    section = "D";
    console.log("\n=== D. End-to-end role change over real HTTP ===");

    const { getNativeDb } = await import("./src/config/database.js");
    const { createAuth } = await import("./src/config/auth.js");
    const { createApp } = await import("./src/app.js");

    globalThis.betterAuthInstance = createAuth(getNativeDb());
    const app = createApp();
    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const e2eEmails = [];
    function makeClient() {
      const jar = new Map();
      return {
        async request(method, path, body) {
          const headers = { Origin: "http://localhost:3000" };
          if (body !== undefined) headers["Content-Type"] = "application/json";
          if (jar.size > 0) headers.Cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
          const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
          for (const cookie of response.headers.getSetCookie()) {
            const pair = cookie.split(";")[0];
            const index = pair.indexOf("=");
            jar.set(pair.slice(0, index).trim(), pair.slice(index + 1));
          }
          const text = await response.text();
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch { json = null; }
          return { status: response.status, body: json };
        },
      };
    }

    const e2eBuyer = makeClient();
    const buyerEmail = `task14-e2e-buyer-${Date.now()}@pixelmart-test.local`;
    e2eEmails.push(buyerEmail);
    await e2eBuyer.request("POST", "/api/auth/sign-up/email", { email: buyerEmail, password: "Str0ng-Passw0rd!9", name: "E2E Buyer" });

    let httpRes = await e2eBuyer.request("GET", "/api/buyer/cart");
    assert(httpRes.status === 200, "E2E: new Buyer session can access buyer routes");
    httpRes = await e2eBuyer.request("GET", "/api/seller/products");
    assert(httpRes.status === 403, "E2E: Buyer cannot access seller routes before approval");

    httpRes = await e2eBuyer.request("POST", "/api/buyer/seller-applications", { storeName: "E2E Store", storeDescription: "End to end store application." });
    assert(httpRes.status === 201, "E2E: Buyer submits an application over HTTP");
    const e2eApplicationId = httpRes.body?.data?.application?.id;

    httpRes = await e2eBuyer.request("PATCH", `/api/admin/seller-applications/${e2eApplicationId}/approve`);
    assert(httpRes.status === 403, "E2E: Buyer cannot approve their own application");

    const e2eAdmin = makeClient();
    const adminEmail = `task14-e2e-admin-${Date.now()}@pixelmart-test.local`;
    e2eEmails.push(adminEmail);
    await e2eAdmin.request("POST", "/api/auth/sign-up/email", { email: adminEmail, password: "Str0ng-Passw0rd!9", name: "E2E Admin" });
    const adminUser = await db.collection("users").findOne({ email: adminEmail });
    await db.collection("users").updateOne({ _id: adminUser._id }, { $set: { role: "admin" } });

    httpRes = await e2eAdmin.request("PATCH", `/api/admin/seller-applications/${e2eApplicationId}/approve`);
    assert(httpRes.status === 200, "E2E: Admin approves the application over HTTP");

    httpRes = await e2eBuyer.request("GET", "/api/seller/products");
    assert(httpRes.status === 200, "E2E: approved Buyer immediately gets Seller access (same session cookie)");
    httpRes = await e2eBuyer.request("GET", "/api/buyer/cart");
    assert(httpRes.status === 403, "E2E: the promoted user is no longer accepted as a Buyer");

    server.close();
    await new Promise((resolve) => server.once("close", resolve));
    delete globalThis.betterAuthInstance;

    // Cleanup E2E users created over HTTP
    const e2eUsers = await db.collection("users").find({ email: { $in: e2eEmails } }).toArray();
    const e2eIds = e2eUsers.map((user) => user._id);
    await db.collection("sessions").deleteMany({ $or: [{ userId: { $in: e2eIds } }, { userId: { $in: e2eIds.map(String) } }] });
    await db.collection("accounts").deleteMany({ $or: [{ userId: { $in: e2eIds } }, { userId: { $in: e2eIds.map(String) } }] });
    await db.collection("users").deleteMany({ email: { $in: e2eEmails } });
  } finally {
    await Review.deleteMany({}).catch(() => {});
    await SellerApplication.deleteMany({}).catch(() => {});
    await Product.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await db.collection("users").deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Reviews & seller application test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; database-backed tests were not run.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
