// Seller dashboard API tests for PixelMart Phase 6 Task 12.
// Run with: node test-seller-dashboard.mjs
//
// Section A: authorization guards (mocked Better Auth API) - no database.
// Section B: route structure - no database.
// Section C: controller/aggregation tests against a real MongoDB.
//
// Safe cleanup: only documents created by this test are deleted.

import mongoose from "mongoose";
import { Order } from "./src/models/order.model.js";
import { Product } from "./src/models/product.model.js";
import { requireAuth, requireRole, requireNotBlocked } from "./src/middleware/auth.mjs";

const { env } = await import("./src/config/env.js");
const {
  getSellerOverview,
  getSellerSales,
  getSellerEarnings,
  getSellerProductPerformance,
} = await import("./src/controllers/sellerDashboard.controller.js");
const { sellerDashboardRouter } = await import("./src/routes/sellerDashboard.routes.js");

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

function mockReq({ user, query = {} } = {}) {
  return { user, query, params: {}, body: {} };
}
function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { res.statusCode = code; return res; },
    json(payload) { res.body = payload; return res; },
  };
  return res;
}
async function callController(handler, req) {
  const res = mockRes();
  await handler(req, res);
  return res;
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

for (const role of ["buyer", "admin"]) {
  const error = await runMiddleware(requireRole("seller"), guardReq({ id: "u_1", role }));
  assert(error?.statusCode === 403, `${role} rejected from seller-only routes with 403`);
}
assert((await runMiddleware(requireRole("seller"), guardReq({ id: "seller_1", role: "seller" }))) === null, "Seller passes the seller-only guard");

const blockedError = await runMiddleware(requireNotBlocked(), guardReq({ id: "seller_1", role: "seller", isBlocked: true }));
assert(blockedError?.statusCode === 403, "Blocked seller rejected with 403");

// ============================================================
// B. ROUTE STRUCTURE
// ============================================================
section = "B";
console.log("\n=== B. Route structure ===");

const stack = sellerDashboardRouter.stack;
const routePaths = stack.filter((layer) => layer.route).map((layer) => ({ path: layer.route.path, methods: Object.keys(layer.route.methods) }));
const hasRoute = (path) => routePaths.some((entry) => entry.path === path && entry.methods.includes("get"));
assert(hasRoute("/overview") && hasRoute("/sales") && hasRoute("/earnings") && hasRoute("/products/performance"), "All four dashboard GET routes are registered");
assert(stack.filter((layer) => !layer.route).length === 3, "Router declares exactly 3 guards (auth, seller role, not blocked)");

// ============================================================
// C. CONTROLLER / AGGREGATION TESTS (real MongoDB)
// ============================================================
section = "C";
console.log("\n=== C. Dashboard aggregation tests (MongoDB) ===");

let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_seller_dashboard_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_seller_dashboard_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Dashboard aggregation tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Order.deleteMany({});
    await Product.deleteMany({});

    const sellerA = "seller_a_dashboard_test";
    const sellerB = "seller_b_dashboard_test";
    const sellerEmpty = "seller_empty_test";

    const productA1 = new mongoose.Types.ObjectId();
    const productA2 = new mongoose.Types.ObjectId();
    const productB1 = new mongoose.Types.ObjectId();

    async function insertProduct(id, seller, title, approvalStatus, active) {
      await Product.collection.insertOne({
        _id: id,
        seller,
        title,
        shortDescription: "Dashboard test product",
        description: "Dashboard test product description",
        price: 10000,
        category: new mongoose.Types.ObjectId(),
        tags: [],
        thumbnail: "/placeholder-thumbnail.svg",
        fileId: "products/dash/file.pdf",
        fileType: "pdf",
        fileSize: 1024,
        approvalStatus,
        active,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    await insertProduct(productA1, sellerA, "Seller A Product One", "approved", true);
    await insertProduct(productA2, sellerA, "Seller A Product Two", "pending", false);
    await insertProduct(productB1, sellerB, "Seller B Product One", "approved", true);

    async function insertOrder({ createdAt, paymentStatus, items, allocations, total }) {
      const _id = new mongoose.Types.ObjectId();
      const subtotal = items.reduce((sum, item) => sum + item.lineSubtotal, 0);
      await Order.collection.insertOne({
        _id,
        buyer: "buyer_dashboard_test",
        items,
        sellerAllocations: allocations,
        subtotal,
        platformCommission: allocations.reduce((sum, a) => sum + a.allocatedCommission, 0),
        sellerNetEarning: allocations.reduce((sum, a) => sum + a.sellerNetEarning, 0),
        total: total ?? subtotal,
        paymentStatus,
        orderStatus: "pending",
        createdAt,
        updatedAt: createdAt,
      });
      return _id;
    }

    const itemA1x2 = { product: productA1, seller: sellerA, quantity: 2, priceSnap: 10000, lineSubtotal: 20000 };
    const itemA1x1 = { product: productA1, seller: sellerA, quantity: 1, priceSnap: 3000, lineSubtotal: 3000 };
    const itemA1x7 = { product: productA1, seller: sellerA, quantity: 1, priceSnap: 7000, lineSubtotal: 7000 };
    const itemA2 = { product: productA2, seller: sellerA, quantity: 1, priceSnap: 5000, lineSubtotal: 5000 };
    const itemB1 = { product: productB1, seller: sellerB, quantity: 1, priceSnap: 5000, lineSubtotal: 5000 };

    const allocA = (subtotal) => ({ sellerId: sellerA, sellerSubtotal: subtotal, allocatedCommission: Math.floor(subtotal / 10), sellerNetEarning: subtotal - Math.floor(subtotal / 10) });
    const allocB = { sellerId: sellerB, sellerSubtotal: 5000, allocatedCommission: 500, sellerNetEarning: 4500 };

    const o1 = await insertOrder({ createdAt: new Date("2026-01-15T10:00:00Z"), paymentStatus: "completed", items: [itemA1x2, itemB1], allocations: [allocA(20000), allocB] });
    await insertOrder({ createdAt: new Date("2026-01-20T10:00:00Z"), paymentStatus: "pending", items: [itemA1x1], allocations: [allocA(3000)] });
    await insertOrder({ createdAt: new Date("2026-02-05T10:00:00Z"), paymentStatus: "failed", items: [itemA1x1], allocations: [allocA(1000)] });
    await insertOrder({ createdAt: new Date("2026-02-10T10:00:00Z"), paymentStatus: "refunded", items: [itemA1x1], allocations: [allocA(2000)] });
    await insertOrder({ createdAt: new Date("2026-02-20T10:00:00Z"), paymentStatus: "completed", items: [itemA2], allocations: [allocA(5000)] });
    await insertOrder({ createdAt: new Date("2026-03-05T10:00:00Z"), paymentStatus: "completed", items: [itemA1x7], allocations: [allocA(7000)] });

    const orderSnapshotBefore = JSON.stringify(await Order.findById(o1).lean());

    // ---- Overview ----
    let res = await callController(getSellerOverview, mockReq({ user: { id: sellerA, role: "seller" } }));
    const overview = res.body.data.overview;
    assert(
      overview.completedOrders === 3 && overview.grossSales === 32000 && overview.platformCommission === 3200 && overview.netEarnings === 28800,
      "Overview uses only persisted completed allocations (3 orders, 32000/3200/28800)"
    );
    assert(
      overview.totalProducts === 2 && overview.approvedProducts === 1 && overview.activeApprovedProducts === 1 && overview.pendingProducts === 1,
      "Overview product counts are correct"
    );
    assert(Array.isArray(overview.recentSales) && overview.recentSales.length === 3, "Overview recent sales limited to completed orders");

    // Seller B sees only their own numbers.
    res = await callController(getSellerOverview, mockReq({ user: { id: sellerB, role: "seller" } }));
    const overviewB = res.body.data.overview;
    assert(overviewB.completedOrders === 1 && overviewB.grossSales === 5000 && overviewB.netEarnings === 4500, "Seller B sees only their own allocation (5000/4500)");

    // ---- Sales list ----
    res = await callController(getSellerSales, mockReq({ user: { id: sellerA, role: "seller" }, query: { page: "1", limit: "2" } }));
    assert(res.body.data.sales.length === 2 && res.body.meta.total === 6 && res.body.meta.totalPages === 3, "Sales pagination works (page 1, limit 2 of 6)");
    assert(
      res.body.data.sales.every((sale) => !("buyer" in sale)),
      "Sales rows do not leak buyer identity"
    );
    res = await callController(getSellerSales, mockReq({ user: { id: sellerA, role: "seller" }, query: { page: "3", limit: "2" } }));
    assert(res.body.data.sales.length === 2 && res.body.meta.hasPrevPage === true && res.body.meta.hasNextPage === false, "Sales pagination last page correct");

    res = await callController(getSellerSales, mockReq({ user: { id: sellerA, role: "seller" }, query: { paymentStatus: "pending" } }));
    assert(res.body.data.sales.length === 1 && res.body.data.sales[0].paymentStatus === "pending", "Sales status filter works (pending only)");

    res = await callController(getSellerSales, mockReq({ user: { id: sellerA, role: "seller" }, query: { from: "2026-02-01", to: "2026-02-28" } }));
    assert(res.body.data.sales.length === 3, "Sales date range filter works (February)");

    // Client-supplied sellerId is rejected by the strict schema.
    const overrideError = await expectError(
      () => callController(getSellerSales, mockReq({ user: { id: sellerA, role: "seller" }, query: { sellerId: sellerB } })),
      400, "ERR_VALIDATION"
    );
    assert(overrideError !== null, "Seller ID supplied in query cannot override the session identity (400)");

    // ---- Earnings ----
    res = await callController(getSellerEarnings, mockReq({ user: { id: sellerA, role: "seller" } }));
    const earnings = res.body.data.earnings;
    assert(
      earnings.grossSales === 32000 && earnings.platformCommission === 3200 && earnings.netEarnings === 28800,
      "Earnings include only completed orders"
    );
    assert(earnings.pendingOrders === 1 && earnings.pendingGrossSales === 3000 && earnings.pendingNetEarnings === 2700, "Pending payments reported separately from earnings");
    assert(earnings.refundedOrders === 1 && earnings.failedOrders === 1, "Refunded and failed orders counted separately, excluded from earnings");
    assert(earnings.isWithdrawable === false, "Earnings are explicitly not a withdrawable balance");
    assert(
      earnings.monthly.length === 3 &&
        earnings.monthly[0].month === "2026-01" &&
        earnings.monthly[0].grossSales === 20000 &&
        earnings.monthly[1].month === "2026-02" &&
        earnings.monthly[1].netEarnings === 4500,
      "Monthly series grouped correctly from completed orders"
    );

    // ---- Product performance ----
    res = await callController(getSellerProductPerformance, mockReq({ user: { id: sellerA, role: "seller" }, query: { page: "1", limit: "1" } }));
    assert(res.body.data.products.length === 1 && res.body.meta.total === 2, "Product performance pagination works");
    assert(
      res.body.data.products[0].unitsSold === 3 && res.body.data.products[0].grossSales === 27000 && res.body.data.products[0].title === "Seller A Product One",
      "Product performance aggregates completed units and gross (A1: 3 units, 27000)"
    );

    // ---- Empty seller ----
    res = await callController(getSellerOverview, mockReq({ user: { id: sellerEmpty, role: "seller" } }));
    assert(res.body.data.overview.grossSales === 0 && res.body.data.overview.completedOrders === 0, "Empty seller overview returns zeros");
    res = await callController(getSellerSales, mockReq({ user: { id: sellerEmpty, role: "seller" }, query: {} }));
    assert(res.body.data.sales.length === 0 && res.body.meta.total === 0, "Empty seller sales list is valid and empty");
    res = await callController(getSellerEarnings, mockReq({ user: { id: sellerEmpty, role: "seller" } }));
    assert(res.body.data.earnings.monthly.length === 0 && res.body.data.earnings.netEarnings === 0, "Empty seller earnings are zero");
    res = await callController(getSellerProductPerformance, mockReq({ user: { id: sellerEmpty, role: "seller" }, query: {} }));
    assert(res.body.data.products.length === 0, "Empty seller performance list is empty");

    // ---- Historical snapshots unchanged ----
    const orderSnapshotAfter = JSON.stringify(await Order.findById(o1).lean());
    assert(orderSnapshotBefore === orderSnapshotAfter, "Order price/commission snapshots are unchanged by dashboard queries");

    await Order.deleteMany({});
    await Product.deleteMany({});
  } finally {
    await Order.deleteMany({}).catch(() => {});
    await Product.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Seller dashboard test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; aggregation tests were not run.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
