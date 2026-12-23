// Task 15 API tests: admin users/payments/stats, Explore search, buyer profile,
// buyer/seller reviews lists (PixelMart Phase 6).
// Run with: node test-task15-apis.mjs
//
// Section A: authorization guards (mocked Better Auth API) - no database.
// Section B: admin management APIs against a real MongoDB.
// Section C: Explore product search against a real MongoDB.
// Section D: buyer profile / buyer reviews / seller reviews against MongoDB.

import mongoose from "mongoose";
import { env } from "./src/config/env.js";
import { Product } from "./src/models/product.model.js";
import { Order } from "./src/models/order.model.js";
import { Review } from "./src/models/review.model.js";
import { Payment } from "./src/models/payment.model.js";
import { Category } from "./src/models/category.model.js";
import { requireAuth, requireRole } from "./src/middleware/auth.mjs";
import * as admin from "./src/controllers/adminManagement.controller.js";
import { searchProducts } from "./src/controllers/productSearch.controller.js";
import { getProfile, updateProfile } from "./src/controllers/profile.controller.js";
import { listMyReviews } from "./src/controllers/review.controller.js";
import { getSellerReviews } from "./src/controllers/sellerDashboard.controller.js";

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
// A. GUARDS (mocked Better Auth API)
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

for (const role of ["buyer", "seller"]) {
  assert((await runMiddleware(requireRole("admin"), guardReq({ id: "u_1", role })))?.statusCode === 403, `${role} rejected from admin routes with 403`);
}
for (const role of ["seller", "admin"]) {
  assert((await runMiddleware(requireRole("buyer"), guardReq({ id: "u_1", role })))?.statusCode === 403, `${role} rejected from buyer-only routes with 403`);
}
assert((await runMiddleware(requireRole("seller"), guardReq({ id: "u_1", role: "buyer" })))?.statusCode === 403, "Buyer rejected from seller review APIs with 403");

// ============================================================
// B-D require MongoDB
// ============================================================
let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_task15_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_task15_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed tests were NOT run.");
}

if (dbAvailable) {
  const db = mongoose.connection.db;
  const createdUserIds = [];
  try {
    await Product.deleteMany({});
    await Order.deleteMany({});
    await Review.deleteMany({});
    await Payment.deleteMany({});
    await Category.deleteMany({});

    // ---- Fixtures ----
    async function insertUser(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await db.collection("users").insertOne({
        _id,
        name: "Task15 User",
        email: `task15-${_id}@pixelmart-test.local`,
        role: "buyer",
        isBlocked: false,
        sellerApplication: null,
        createdAt: new Date(),
        ...overrides,
      });
      createdUserIds.push(_id);
      return _id.toString();
    }

    const admin1 = await insertUser({ name: "Admin One", email: "admin1@task15.local", role: "admin" });
    const admin2 = await insertUser({ name: "Admin Two", email: "admin2@task15.local", role: "admin" });
    const buyer1 = await insertUser({ name: "Buyer One", email: "buyer1@task15.local" });
    const seller1 = await insertUser({ name: "Seller One", email: "seller1@task15.local", role: "seller" });
    const blockedBuyer = await insertUser({ name: "Blocked Buyer", email: "blocked@task15.local", isBlocked: true });

    const category = await Category.create({ name: "Graphics", slug: "graphics", description: "Design assets" });

    let productCounter = 0;
    async function insertProduct(overrides = {}) {
      productCounter += 1;
      const _id = new mongoose.Types.ObjectId();
      await Product.collection.insertOne({
        _id,
        seller: seller1,
        title: `Product ${productCounter}`,
        shortDescription: "Short summary",
        description: "Long description",
        price: 10000,
        discountPrice: null,
        category: category._id,
        tags: [],
        thumbnail: "/placeholder-thumbnail.svg",
        fileId: "products/private/secret-key.pdf",
        fileType: "pdf",
        approvalStatus: "approved",
        active: true,
        createdAt: new Date(Date.now() - productCounter * 1000),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id;
    }

    const p1 = await insertProduct({ title: "Alpha Design Pack", tags: ["design", "ui"], price: 10000 });
    const p2 = await insertProduct({ title: "Beta Template Kit", price: 20000, fileType: "zip" });
    const p3 = await insertProduct({ title: "Gamma Plugin", price: 5000 });
    const pendingProduct = await insertProduct({ title: "Pending Product", approvalStatus: "pending" });
    const inactiveProduct = await insertProduct({ title: "Inactive Product", active: false });

    async function insertOrder({ buyer = "buyer_order_test", paymentStatus = "completed", items }) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer,
        items,
        sellerAllocations: [],
        subtotal: items.reduce((sum, i) => sum + i.lineSubtotal, 0),
        platformCommission: 0,
        sellerNetEarning: 0,
        total: items.reduce((sum, i) => sum + i.lineSubtotal, 0),
        paymentStatus,
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      return _id;
    }

    const orderPaid1 = await insertOrder({ items: [{ product: p1, seller: seller1, quantity: 2, priceSnap: 10000, lineSubtotal: 20000 }] });
    await insertOrder({ items: [{ product: p2, seller: seller1, quantity: 1, priceSnap: 20000, lineSubtotal: 20000 }] });
    await insertOrder({ paymentStatus: "pending", items: [{ product: p3, seller: seller1, quantity: 5, priceSnap: 5000, lineSubtotal: 25000 }] });

    await Review.create({ product: p1, buyer: buyer1, rating: 5, content: "Excellent", moderationStatus: "approved", verifiedPurchase: true });
    await Review.create({ product: p2, buyer: buyer1, rating: 3, content: "Okay", moderationStatus: "approved", verifiedPurchase: true });
    await Review.create({ product: p3, buyer: buyer1, rating: 1, content: "Pending review", moderationStatus: "pending", verifiedPurchase: true });

    await Payment.create({ order: orderPaid1, buyer: "buyer_order_test", amount: 20000, currency: "BDT", paymentStatus: "completed", transactionId: "TXN_TASK15_A", sslcommerz_tran_id: "PMT15A", gateway_status: "completed" });
    await Payment.create({ order: orderPaid1, buyer: "buyer_order_test", amount: 20000, currency: "BDT", paymentStatus: "pending", sslcommerz_tran_id: "PMT15B" });

    // ============================================================
    section = "B";
    console.log("\n=== B. Admin management APIs ===");

    let res = await call(admin.listUsers, mockReq({ user: { id: admin1, role: "admin" }, query: { page: "1", limit: "2" } }));
    assert(res.body.meta.total >= 5 && res.body.data.users.length === 2, "Admin user list paginates correctly");
    const listedUserKeys = Object.keys(res.body.data.users[0]).sort().join(",");
    assert(listedUserKeys === "createdAt,email,id,isBlocked,name,role", "Admin user list exposes only safe fields (no credentials/sessions)");

    res = await call(admin.listUsers, mockReq({ user: { id: admin1, role: "admin" }, query: { search: "buyer1@" } }));
    assert(res.body.data.users.length === 1 && res.body.data.users[0].email === "buyer1@task15.local", "Admin user search by email works");

    res = await call(admin.listUsers, mockReq({ user: { id: admin1, role: "admin" }, query: { role: "admin" } }));
    assert(res.body.data.users.length === 2 && res.body.data.users.every((u) => u.role === "admin"), "Admin user role filter works");

    res = await call(admin.listUsers, mockReq({ user: { id: admin1, role: "admin" }, query: { blocked: "true" } }));
    assert(res.body.data.users.length === 1 && res.body.data.users[0].isBlocked === true, "Admin user blocked filter works");

    res = await call(admin.getUser, mockReq({ user: { id: admin1, role: "admin" }, params: { id: buyer1 } }));
    assert(res.body.data.user.id === buyer1 && !("sellerApplication" in res.body.data.user), "Admin user details are safe and complete");
    assert((await expectError(() => call(admin.getUser, mockReq({ user: { id: admin1 }, params: { id: new mongoose.Types.ObjectId().toString() } })), 404, "ERR_USER_NOT_FOUND")) !== null, "Unknown user returns 404");
    assert((await expectError(() => call(admin.getUser, mockReq({ user: { id: admin1 }, params: { id: "bad-id" } })), 400, "ERR_INVALID_USER_ID")) !== null, "Invalid user ID rejected");

    res = await call(admin.blockUser, mockReq({ user: { id: admin1, role: "admin" }, params: { id: buyer1 } }));
    assert(res.body.data.user.isBlocked === true && (await db.collection("users").findOne({ _id: new mongoose.Types.ObjectId(buyer1) })).isBlocked === true, "Admin can block a user");
    res = await call(admin.unblockUser, mockReq({ user: { id: admin1, role: "admin" }, params: { id: buyer1 } }));
    assert(res.body.data.user.isBlocked === false, "Admin can unblock a user");

    assert((await expectError(() => call(admin.blockUser, mockReq({ user: { id: admin1 }, params: { id: admin1 } })), 409, "ERR_CANNOT_BLOCK_SELF")) !== null, "Admin cannot block themselves");

    // Last active admin protection: caller is a blocked admin, target is the only active admin.
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(admin2) }, { $set: { isBlocked: true } });
    assert((await expectError(() => call(admin.blockUser, mockReq({ user: { id: admin2 }, params: { id: admin1 } })), 409, "ERR_LAST_ACTIVE_ADMIN")) !== null, "Last active admin cannot be blocked");
    await db.collection("users").updateOne({ _id: new mongoose.Types.ObjectId(admin2) }, { $set: { isBlocked: false } });

    // Role changes are not exposed by the admin user API
    const { adminUserRouter } = await import("./src/routes/adminManagement.routes.js");
    const userRouteMutations = adminUserRouter.stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route.methods));
    assert(!userRouteMutations.includes("put") && !userRouteMutations.includes("post") && !userRouteMutations.includes("delete"), "Admin user API exposes no create/delete routes (no role change endpoint)");

    // Payments (read-only)
    res = await call(admin.listPayments, mockReq({ user: { id: admin1 }, query: { status: "completed" } }));
    assert(res.body.data.payments.length === 1 && res.body.data.payments[0].paymentStatus === "completed", "Admin payment list filters by status");
    res = await call(admin.listPayments, mockReq({ user: { id: admin1 }, query: { search: "TXN_TASK15_A" } }));
    assert(res.body.data.payments.length === 1, "Admin payment search by transaction ID works");
    res = await call(admin.listPayments, mockReq({ user: { id: admin1 }, query: { search: String(orderPaid1) } }));
    assert(res.body.data.payments.length === 2, "Admin payment search by order ID works");
    const paymentKeys = Object.keys(res.body.data.payments[0]).join(",");
    assert(!paymentKeys.includes("store") && !paymentKeys.includes("verificationMetadata"), "Admin payment rows expose no gateway secrets");
    const { adminPaymentRouter } = await import("./src/routes/adminManagement.routes.js");
    assert(adminPaymentRouter.stack.filter((l) => l.route).every((l) => Object.keys(l.route.methods).join() === "get"), "Admin payment API is read-only (GET only)");

    // Stats
    res = await call(admin.getAdminStats, mockReq({ user: { id: admin1 } }));
    assert(
      res.body.data.stats.totalUsers >= 5 &&
        res.body.data.stats.totalAdmins === 2 &&
        res.body.data.stats.blockedUsers === 1 &&
        res.body.data.stats.completedPayments === 1 &&
        res.body.data.stats.verifiedGrossRevenue > 0,
      "Admin stats return real database counts"
    );

    // ============================================================
    section = "C";
    console.log("\n=== C. Explore product search ===");

    async function search(query = {}) {
      return call(searchProducts, mockReq({ query }));
    }

    res = await search();
    assert(res.body.meta.total === 3, "Only approved+active products are listed (pending/inactive excluded)");
    assert(!JSON.stringify(res.body).includes("products/private"), "Search results never expose private storage keys");

    res = await search({ q: "alpha" });
    assert(res.body.data.products.length === 1 && res.body.data.products[0].title === "Alpha Design Pack", "Search by title works");
    res = await search({ q: "design" });
    assert(res.body.data.products.length === 1, "Search by tag works");
    res = await search({ q: "(.*" });
    assert(res.body.data.products.length === 0, "Regex-special input is escaped (no injection match-all)");

    res = await search({ category: "graphics" });
    assert(res.body.meta.total === 3, "Category filter by slug works");
    res = await search({ category: "unknown-category" });
    assert(res.body.meta.total === 0 && res.body.data.products.length === 0, "Unknown category returns an honest empty result");

    res = await search({ minPrice: 6000, maxPrice: 15000 });
    assert(res.body.data.products.length === 1 && res.body.data.products[0].price === 10000, "Price range filter works");

    res = await search({ minRating: 4 });
    assert(res.body.data.products.length === 1 && res.body.data.products[0].rating === 5, "Rating filter uses approved review aggregates");

    res = await search({ fileType: "zip" });
    assert(res.body.data.products.length === 1 && res.body.data.products[0].title === "Beta Template Kit", "File type filter works");

    res = await search({ sort: "price_asc" });
    assert(res.body.data.products[0].price === 5000, "Price ascending sort works");
    res = await search({ sort: "price_desc" });
    assert(res.body.data.products[0].price === 20000, "Price descending sort works");
    res = await search({ sort: "newest" });
    assert(res.body.data.products[0].title === "Alpha Design Pack", "Newest sort works (deterministic)");
    res = await search({ sort: "best_selling" });
    assert(
      res.body.data.products[0].id === String(p1) && res.body.data.products[0].unitsSold === 2,
      "Best-selling sort uses real completed-order units"
    );

    res = await search({ page: "2", limit: "2" });
    assert(res.body.data.products.length === 1 && res.body.meta.page === 2 && res.body.meta.totalPages === 2, "Pagination metadata is accurate");

    assert((await expectError(() => search({ $where: "this.price > 0" }), 400, "ERR_VALIDATION")) !== null, "Raw MongoDB operators rejected");
    assert((await expectError(() => search({ minPrice: 20000, maxPrice: 1000 }), 400, "ERR_VALIDATION")) !== null, "Inverted price range rejected");

    // ============================================================
    section = "D";
    console.log("\n=== D. Buyer profile and review lists ===");

    res = await call(getProfile, mockReq({ user: { id: buyer1, role: "buyer" } }));
    assert(res.body.data.user.id === buyer1 && res.body.data.user.role === "buyer" && !("password" in res.body.data.user), "Buyer profile returns safe fields only");

    res = await call(updateProfile, mockReq({ user: { id: buyer1, role: "buyer" }, body: { name: "Buyer One Updated" } }));
    assert(res.body.data.user.name === "Buyer One Updated", "Buyer can update their display name");
    assert((await expectError(() => call(updateProfile, mockReq({ user: { id: buyer1 }, body: { name: "X", role: "admin" } })), 400, "ERR_VALIDATION")) !== null, "Profile update rejects role escalation fields");
    assert((await expectError(() => call(updateProfile, mockReq({ user: { id: buyer1 }, body: { name: "X" } })), 400, "ERR_VALIDATION")) !== null, "Profile update rejects too-short names");

    res = await call(listMyReviews, mockReq({ user: { id: buyer1, role: "buyer" }, query: {} }));
    assert(res.body.data.reviews.length === 3 && res.body.data.reviews.every((r) => ["approved", "pending"].includes(r.moderationStatus)), "Buyer review list returns all their own reviews with statuses");

    res = await call(getSellerReviews, mockReq({ user: { id: seller1, role: "seller" }, query: {} }));
    assert(res.body.data.reviews.length === 3 && res.body.data.reviews.every((r) => !("buyer" in r)), "Seller review list returns reviews on their products without buyer identity");

    res = await call(getSellerReviews, mockReq({ user: { id: seller1, role: "seller" }, query: { moderationStatus: "approved" } }));
    assert(res.body.data.reviews.length === 2, "Seller review list supports moderation status filter");

    await Product.deleteMany({});
    await Order.deleteMany({});
    await Review.deleteMany({});
    await Payment.deleteMany({});
    await Category.deleteMany({});
  } finally {
    await Product.deleteMany({}).catch(() => {});
    await Order.deleteMany({}).catch(() => {});
    await Review.deleteMany({}).catch(() => {});
    await Payment.deleteMany({}).catch(() => {});
    await Category.deleteMany({}).catch(() => {});
    await db.collection("users").deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Task 15 API test results");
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
