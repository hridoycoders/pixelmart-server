// End-to-end authentication integration tests for PixelMart Phase 6 Task 9.
// Run with: node test-auth-integration.mjs
//
// Starts the REAL Express app with the REAL Better Auth instance over HTTP,
// using a real MongoDB (test database) and browser-compatible cookie handling.
// This is an actual integration test - not mocked middleware.
//
// Safe cleanup: only documents created by this test are deleted.
// Never dropDatabase().

// Test payment configuration MUST be set before env.js loads.
process.env.SSLCOMMERZ_STORE_ID = "test_store_id";
process.env.SSLCOMMERZ_STORE_PASSWORD = "test_store_password";
process.env.SSLCOMMERZ_IS_SANDBOX = "true";

import mongoose from "mongoose";
import { Product } from "./src/models/product.model.js";
import { Cart } from "./src/models/cart.model.js";
import { Order } from "./src/models/order.model.js";
import { Payment } from "./src/models/payment.model.js";

const { env } = await import("./src/config/env.js");

let passed = 0;
let failed = 0;
const failures = [];

function assert(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    failures.push(label);
    console.log(`FAIL: ${label}`);
  }
}

// ============================================================
// Connect to MongoDB (skipped when unavailable)
// ============================================================
let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_auth_integration_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_auth_integration_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Authentication integration tests were NOT run.");
}

if (dbAvailable) {
  const { getNativeDb } = await import("./src/config/database.js");
  const { createAuth } = await import("./src/config/auth.js");
  const { createApp } = await import("./src/app.js");

  const db = getNativeDb();
  const auth = createAuth(db);
  globalThis.betterAuthInstance = auth;

  const app = createApp();
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const realFetch = globalThis.fetch;
  const createdEmails = [];
  const createdProductIds = [];
  const createdBuyerIds = [];

  // Browser-compatible cookie jar: one per simulated user agent.
  function makeClient() {
    const jar = new Map();
    return {
      jar,
      cookieHeader() {
        return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
      },
      storeCookies(response) {
        const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
        for (const cookie of setCookies) {
          const pair = cookie.split(";")[0];
          const index = pair.indexOf("=");
          jar.set(pair.slice(0, index).trim(), pair.slice(index + 1));
        }
      },
      async request(method, path, body, fetchFn = realFetch) {
        const headers = {
          // Browser-style Origin: Better Auth validates it against trustedOrigins.
          Origin: "http://localhost:3000",
        };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (jar.size > 0) headers["Cookie"] = this.cookieHeader();
        const response = await fetchFn(`${baseUrl}${path}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        this.storeCookies(response);
        const text = await response.text();
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        return { status: response.status, body: json, text };
      },
    };
  }

  function uniqueEmail(label) {
    const email = `task9-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@pixelmart-test.local`;
    createdEmails.push(email);
    return email;
  }

  const password = "Str0ng-Passw0rd!9";

  async function setUserFields(email, fields) {
    await db.collection("users").updateOne({ email }, { $set: fields });
  }

  try {
    console.log("\n=== B. Better Auth handler mounted ===");

    const buyer = makeClient();
    const buyerEmail = uniqueEmail("buyer");
    let res = await buyer.request("POST", "/api/auth/sign-up/email", {
      email: buyerEmail,
      password,
      name: "Task9 Buyer",
    });
    assert(res.status === 200 || res.status === 201, `Better Auth sign-up is mounted and succeeded (status ${res.status}, not 501)`);
    assert(buyer.jar.size > 0, "Sign-up issues a session cookie");

    let session = await buyer.request("GET", "/api/auth/get-session");
    assert(session.status === 200 && session.body?.user?.email === buyerEmail, "Session retrieval works with the browser cookie");
    const buyerId = session.body.user.id;
    createdBuyerIds.push(buyerId);

    // Role escalation attempt through registration payload
    const escalation = makeClient();
    const escalationEmail = uniqueEmail("escalation");
    await escalation.request("POST", "/api/auth/sign-up/email", {
      email: escalationEmail,
      password,
      name: "Task9 Escalation",
      role: "admin",
      isBlocked: true,
    });
    const escalationSession = await escalation.request("GET", "/api/auth/get-session");
    assert(
      escalationSession.body?.user?.role === "buyer" && escalationSession.body?.user?.isBlocked === false,
      "Role/blocked status cannot be escalated through registration (defaults to buyer, not blocked)"
    );
    createdBuyerIds.push(escalationSession.body.user.id);

    console.log("\n=== C. Session-based authorization ===");

    const anonymous = makeClient();
    res = await anonymous.request("GET", "/api/buyer/profile");
    assert(res.status === 401, "Missing session returns 401");

    res = await buyer.request("GET", "/api/buyer/cart");
    assert(res.status === 200, "Buyer route accepts a real Buyer session");

    res = await buyer.request("GET", "/api/admin/stats");
    assert(res.status === 403, "Buyer is forbidden from admin routes");

    // Seller role (server-controlled, set in DB - authorization is authoritative)
    const seller = makeClient();
    const sellerEmail = uniqueEmail("seller");
    await seller.request("POST", "/api/auth/sign-up/email", { email: sellerEmail, password, name: "Task9 Seller" });
    await setUserFields(sellerEmail, { role: "seller" });
    res = await seller.request("GET", "/api/buyer/cart");
    assert(res.status === 403, "Seller cannot access Buyer cart APIs");
    res = await seller.request("GET", "/api/seller/profile");
    assert(res.status === 200, "Seller can access seller routes");

    // Admin role
    const admin = makeClient();
    const adminEmail = uniqueEmail("admin");
    await admin.request("POST", "/api/auth/sign-up/email", { email: adminEmail, password, name: "Task9 Admin" });
    await setUserFields(adminEmail, { role: "admin" });
    res = await admin.request("GET", "/api/admin/stats");
    assert(res.status === 200, "Admin can access admin routes");

    // requireOwnership (repaired): owner allowed, non-owner forbidden, admin bypasses.
    const sellerSession = await seller.request("GET", "/api/auth/get-session");
    const sellerUserId = sellerSession.body.user.id;
    const ownedProductId = new mongoose.Types.ObjectId();
    await Product.collection.insertOne({
      _id: ownedProductId,
      seller: sellerUserId,
      title: "Owned Product",
      shortDescription: "Ownership test",
      description: "Ownership test product description",
      price: 1000,
      category: new mongoose.Types.ObjectId(),
      tags: [],
      previewImages: [],
      thumbnail: "/placeholder-thumbnail.svg",
      approvalStatus: "approved",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdProductIds.push(ownedProductId);

    const ownerRes = await seller.request("GET", `/api/protected/resource/${ownedProductId}`);
    const nonOwnerRes = await buyer.request("GET", `/api/protected/resource/${ownedProductId}`);
    const adminRes = await admin.request("GET", `/api/protected/resource/${ownedProductId}`);
    assert(ownerRes.status === 200, "requireOwnership allows the resource owner");
    assert(nonOwnerRes.status === 403, "requireOwnership forbids a non-owner");
    assert(adminRes.status === 200, "requireOwnership allows an admin");

    // Blocked user
    const blocked = makeClient();
    const blockedEmail = uniqueEmail("blocked");
    await blocked.request("POST", "/api/auth/sign-up/email", { email: blockedEmail, password, name: "Task9 Blocked" });
    await setUserFields(blockedEmail, { isBlocked: true });
    res = await blocked.request("GET", "/api/buyer/cart");
    assert(res.status === 403, "Blocked user is rejected from protected routes");

    console.log("\n=== D. Logout invalidates the session ===");
    const logoutClient = makeClient();
    const logoutEmail = uniqueEmail("logout");
    await logoutClient.request("POST", "/api/auth/sign-up/email", { email: logoutEmail, password, name: "Task9 Logout" });
    const beforeLogout = await logoutClient.request("GET", "/api/buyer/profile");
    await logoutClient.request("POST", "/api/auth/sign-out", {});
    const afterLogout = await logoutClient.request("GET", "/api/buyer/profile");
    assert(beforeLogout.status === 200 && afterLogout.status === 401, "Logout invalidates the session (200 before, 401 after)");

    console.log("\n=== E. Payment checkout authentication (real session) ===");

    // Approved, active product owned by another seller.
    const productId = new mongoose.Types.ObjectId();
    await Product.collection.insertOne({
      _id: productId,
      seller: "seller_payment_owner",
      title: "Task9 Digital Product",
      shortDescription: "Integration test product",
      description: "Integration test product description",
      price: 125050,
      discountPrice: null,
      category: new mongoose.Types.ObjectId(),
      tags: [],
      previewImages: [],
      thumbnail: "/placeholder-thumbnail.svg",
      fileType: "pdf",
      fileSize: 1024,
      fileId: null,
      approvalStatus: "approved",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdProductIds.push(productId);

    const checkoutBuyer = makeClient();
    const checkoutEmail = uniqueEmail("checkout");
    await checkoutBuyer.request("POST", "/api/auth/sign-up/email", { email: checkoutEmail, password, name: "Task9 Checkout" });
    const checkoutSession = await checkoutBuyer.request("GET", "/api/auth/get-session");
    const checkoutBuyerId = checkoutSession.body.user.id;
    createdBuyerIds.push(checkoutBuyerId);

    res = await checkoutBuyer.request("POST", "/api/buyer/cart", { productId: productId.toString(), quantity: 1 });
    assert(res.status === 201, "Buyer adds an approved product to the cart");
    res = await checkoutBuyer.request("GET", "/api/buyer/cart");
    assert(res.status === 200 && res.body?.data?.items?.length === 1, "Buyer loads their cart");

    res = await checkoutBuyer.request("POST", "/api/buyer/orders", {
      items: [{ productId: productId.toString(), quantity: 1 }],
    });
    assert(res.status === 201, "Buyer creates an order");
    const orderId = res.body?.data?.order?.id;

    // Mock only the SSLCOMMERZ HTTP call; the PixelMart HTTP requests stay real.
    const gatewayMock = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: "SUCCESS",
        GatewayPageURL: "https://sandbox.sslcommerz.com/pay/task9",
        sessionkey: "TASK9_SESSION",
      }),
    });
    globalThis.fetch = gatewayMock;
    let paymentRes;
    try {
      paymentRes = await checkoutBuyer.request("POST", "/api/buyer/payments/initiate", {
        orderId,
        customer: {
          name: "Task9 Checkout",
          email: "checkout@example.com",
          phone: "01700000000",
          address1: "1 Test Street",
          city: "Dhaka",
        },
      });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert(paymentRes.status === 201 && typeof paymentRes.body?.data?.payment?.gatewayPageURL === "string", "Buyer with a real session initiates payment (gateway mocked)");

    // Another buyer cannot initiate payment for that order.
    const otherBuyer = makeClient();
    const otherEmail = uniqueEmail("other");
    await otherBuyer.request("POST", "/api/auth/sign-up/email", { email: otherEmail, password, name: "Task9 Other" });
    createdBuyerIds.push((await otherBuyer.request("GET", "/api/auth/get-session")).body.user.id);
    globalThis.fetch = gatewayMock;
    let otherRes;
    try {
      otherRes = await otherBuyer.request("POST", "/api/buyer/payments/initiate", {
        orderId,
        customer: { name: "Other", email: "other@example.com", phone: "01700000001", address1: "2 Test Street", city: "Dhaka" },
      });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert(otherRes.status === 403, "Another buyer cannot initiate payment for that order");

    // Seller/Admin cannot initiate Buyer payment.
    globalThis.fetch = gatewayMock;
    let sellerPayRes;
    try {
      sellerPayRes = await seller.request("POST", "/api/buyer/payments/initiate", {
        orderId,
        customer: { name: "Seller", email: "seller@example.com", phone: "01700000002", address1: "3 Test Street", city: "Dhaka" },
      });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert(sellerPayRes.status === 403, "Seller cannot initiate buyer payment");

    // Payment remains pending: only verified gateway finalization may complete it.
    const paymentDoc = await Payment.findOne({ order: orderId }).lean();
    const orderDoc = await Order.findById(orderId).lean();
    assert(
      paymentDoc?.paymentStatus === "pending" && orderDoc?.paymentStatus === "pending",
      "Payment and Order remain pending after initiation (no premature completion)"
    );
  } finally {
    // ---- Safe cleanup: only documents created by this test ----
    const users = await db.collection("users").find({ email: { $in: createdEmails } }).toArray();
    const userIds = users.map((u) => u.id ?? u._id);
    await db.collection("sessions").deleteMany({ userId: { $in: userIds } });
    await db.collection("accounts").deleteMany({ userId: { $in: userIds } });
    await db.collection("users").deleteMany({ email: { $in: createdEmails } });
    await Product.deleteMany({ _id: { $in: createdProductIds } });
    await Cart.deleteMany({ buyer: { $in: createdBuyerIds } });
    await Order.deleteMany({ buyer: { $in: createdBuyerIds } });
    await Payment.deleteMany({ buyer: { $in: createdBuyerIds } });

    globalThis.fetch = realFetch;
    delete globalThis.betterAuthInstance;
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Auth integration test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available.");
}
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
