// Download authorization & secure file delivery tests (Phase 6 Task 11).
// Run with: node test-download-authorization.mjs
//
// Section A: storage/key unit tests - no database, offline S3 signing.
// Section B: authorization service against a real MongoDB.
// Section C: controller behavior (real MongoDB, offline S3 signing).
//
// AWS credentials below are OBVIOUSLY FAKE test values; no AWS request is
// ever made (presigning is computed locally). Real S3 delivery is NOT tested.

process.env.AWS_REGION = "us-east-1";
process.env.AWS_ACCESS_KEY_ID = "AKIATESTDOWNLOAD00000";
process.env.AWS_SECRET_ACCESS_KEY = "test-secret-access-key";
process.env.AWS_S3_BUCKET = "pixelmart-test-private-bucket";

import mongoose from "mongoose";
import { S3Client } from "@aws-sdk/client-s3";
import { Order } from "./src/models/order.model.js";
import { Product } from "./src/models/product.model.js";

const { env } = await import("./src/config/env.js");
const { isValidObjectKey, createStorageService, MAX_PRESIGNED_URL_EXPIRY_SECONDS } = await import("./src/services/storage.service.js");
const { authorizeProductDownload } = await import("./src/services/download-authorization.service.js");
const { downloadOrderItem } = await import("./src/controllers/download.controller.js");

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

async function expectAsyncError(fn, code) {
  try {
    await fn();
    return null;
  } catch (error) {
    return !code || error.code === code ? error : null;
  }
}

const TEST_SECRET = "test-secret-access-key";
const readyFakeConfig = Object.freeze({
  region: "us-east-1",
  accessKeyId: "AKIATESTDOWNLOAD00000",
  secretAccessKey: TEST_SECRET,
  bucket: "pixelmart-test-private-bucket",
  forcePathStyle: false,
  isReady: true,
});

const collectedOutput = [];

// ============================================================
// A. STORAGE / KEY UNIT TESTS (no database)
// ============================================================
console.log("=== A. Storage and object-key unit tests ===");

for (const key of ["products/abc123/file.pdf", "a/b/c.zip", "file-1.pdf"]) {
  assert(isValidObjectKey(key), `Valid object key accepted: ${key}`);
}
for (const key of ["", " https://x/y.pdf", "https://bucket.s3.amazonaws.com/key.pdf", "/absolute/key.pdf", "a//b.pdf", "a/../b.pdf", "a/./b.pdf", "dir\\file.pdf", "trailing/", "null\u0000byte", 123, null, "x".repeat(1025)]) {
  assert(!isValidObjectKey(key), `Invalid object key rejected: ${String(key).slice(0, 40) || "(empty)"}`);
}

// Storage credentials unavailable
const unconfigured = createStorageService({ config: { ...readyFakeConfig, isReady: false } });
assert((await expectAsyncError(() => unconfigured.generatePresignedDownloadUrl({ key: "a/b.pdf" }), "ERR_STORAGE_UNAVAILABLE")) !== null, "Storage not configured -> ERR_STORAGE_UNAVAILABLE (presign)");
assert((await expectAsyncError(() => unconfigured.getPrivateObjectMetadata("a/b.pdf"), "ERR_STORAGE_UNAVAILABLE")) !== null, "Storage not configured -> ERR_STORAGE_UNAVAILABLE (metadata)");

// Metadata lookup success (mocked S3 command)
const metadataOk = createStorageService({
  config: readyFakeConfig,
  s3Client: { send: async () => ({ ContentLength: 1234, ContentType: "application/pdf", ETag: '"abc"' }) },
});
const metadata = await metadataOk.getPrivateObjectMetadata("products/1/file.pdf");
assert(metadata.contentLength === 1234 && metadata.contentType === "application/pdf", "S3 metadata lookup returns safe metadata");

// Metadata lookup failure
const metadataFail = createStorageService({
  config: readyFakeConfig,
  s3Client: { send: async () => { throw new Error("HeadObject failed for bucket x"); } },
});
assert((await expectAsyncError(() => metadataFail.getPrivateObjectMetadata("products/1/file.pdf"), "ERR_STORAGE_READ_FAILED")) !== null, "S3 metadata lookup failure -> ERR_STORAGE_READ_FAILED (no internal details)");

// Presign failure
const presignFail = createStorageService({
  config: readyFakeConfig,
  s3Client: { send: async () => ({}) },
  presign: async () => { throw new Error("signing failed"); },
});
assert((await expectAsyncError(() => presignFail.generatePresignedDownloadUrl({ key: "a/b.pdf" }), "ERR_STORAGE_PRESIGN_FAILED")) !== null, "Presigned URL generation failure -> ERR_STORAGE_PRESIGN_FAILED");

// Real offline presigning with a real S3Client (no network request is made)
const offlineS3 = new S3Client({
  region: "us-east-1",
  credentials: { accessKeyId: "AKIATESTDOWNLOAD00000", secretAccessKey: TEST_SECRET },
});
const offlineStorage = createStorageService({ config: readyFakeConfig, s3Client: offlineS3 });
const signed = await offlineStorage.generatePresignedDownloadUrl({ key: "products/1/file.pdf", fileName: "my file.pdf", contentType: "application/pdf" });
collectedOutput.push(signed.url.replace(/X-Amz-Signature=[^&]+/, "X-Amz-Signature=[redacted]"));
assert(signed.url.startsWith("https://") && signed.url.includes("X-Amz-Signature="), "Presigned URL generated offline with signature");
assert(signed.url.includes(`X-Amz-Expires=${MAX_PRESIGNED_URL_EXPIRY_SECONDS}`), "Presigned URL expiry is capped at 5 minutes (300s)");
assert(signed.expiresInSeconds === 300 && !Number.isNaN(Date.parse(signed.expiresAt)), "Expiry metadata returned");
assert(decodeURIComponent(signed.url).includes('attachment; filename="my file.pdf"'), "Safe attachment content disposition set");

// Expiry configuration boundary
assert((await expectAsyncError(() => offlineStorage.generatePresignedDownloadUrl({ key: "a/b.pdf", expiresIn: 301 }), "ERR_INVALID_EXPIRY")) !== null, "Expiry above 300s rejected");
assert((await expectAsyncError(() => offlineStorage.generatePresignedDownloadUrl({ key: "a/b.pdf", expiresIn: 0 }), "ERR_INVALID_EXPIRY")) !== null, "Expiry 0 rejected");
const oneSecond = await offlineStorage.generatePresignedDownloadUrl({ key: "a/b.pdf", expiresIn: 1 });
collectedOutput.push(oneSecond.url.replace(/X-Amz-Signature=[^&]+/, "X-Amz-Signature=[redacted]"));
assert(oneSecond.expiresInSeconds === 1, "Expiry of 1s accepted");

// Malformed storage key at the service layer
assert((await expectAsyncError(() => offlineStorage.generatePresignedDownloadUrl({ key: "https://evil/x.pdf" }), "ERR_INVALID_STORAGE_KEY")) !== null, "Raw URL rejected as a storage key");

// Secrets never appear in outputs collected above
assert(!collectedOutput.join("\n").includes(TEST_SECRET), "Secret access key never appears in generated output");

// ============================================================
// B & C require MongoDB
// ============================================================
section = "B";
console.log("\n=== B. Download authorization against MongoDB ===");

let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_download_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_download_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Database-backed authorization tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Order.deleteMany({});
    await Product.deleteMany({});

    const BUYER = "buyer_download_test";
    const OTHER_BUYER = "buyer_other_test";

    const productId = new mongoose.Types.ObjectId();
    const otherProductId = new mongoose.Types.ObjectId();
    const noFileProductId = new mongoose.Types.ObjectId();

    await Product.collection.insertOne({
      _id: productId,
      seller: "seller_dl",
      title: "Test Digital Product",
      shortDescription: "Download test",
      description: "Download test product description",
      price: 10000,
      category: new mongoose.Types.ObjectId(),
      tags: [],
      thumbnail: "/placeholder-thumbnail.svg",
      fileId: "products/dl-test/file.pdf",
      fileType: "pdf",
      fileSize: 2048,
      approvalStatus: "approved",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await Product.collection.insertOne({ ...(await Product.findById(productId).lean()), _id: otherProductId, title: "Other Product" });
    await Product.collection.insertOne({
      _id: noFileProductId,
      seller: "seller_dl",
      title: "No File Product",
      shortDescription: "x",
      description: "No file product description",
      price: 100,
      category: new mongoose.Types.ObjectId(),
      fileId: null,
      fileType: null,
      approvalStatus: "approved",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    async function insertOrder(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Order.collection.insertOne({
        _id,
        buyer: BUYER,
        items: [
          { product: productId, seller: "seller_dl", quantity: 1, priceSnap: 10000, lineSubtotal: 10000 },
          { product: noFileProductId, seller: "seller_dl", quantity: 1, priceSnap: 100, lineSubtotal: 100 },
        ],
        sellerAllocations: [{ sellerId: "seller_dl", sellerSubtotal: 10100, allocatedCommission: 1010, sellerNetEarning: 9090 }],
        subtotal: 10100,
        platformCommission: 1010,
        sellerNetEarning: 9090,
        total: 10100,
        paymentStatus: "completed",
        orderStatus: "pending",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id.toString();
    }

    // Buyer downloading own completed order item
    const paidOrderId = await insertOrder({});
    const authorized = await authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: productId.toString() });
    assert(authorized.storageKey === "products/dl-test/file.pdf" && authorized.fileName === "test-digital-product.pdf", "Buyer authorized for own completed order item (server-controlled key)");
    assert(authorized.contentType === "application/pdf", "MIME type resolved from file type");

    // Repeated authorized downloads
    const authorizedAgain = await authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: productId.toString() });
    assert(JSON.stringify(authorizedAgain) === JSON.stringify(authorized), "Repeated authorized downloads return the same result");

    // Another buyer's order
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: OTHER_BUYER, orderId: paidOrderId, productId: productId.toString() }), "ERR_ORDER_FORBIDDEN")) !== null, "Buyer cannot download from another buyer's order (403)");

    // Payment pending / failed
    const pendingOrderId = await insertOrder({ paymentStatus: "pending" });
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: pendingOrderId, productId: productId.toString() }), "ERR_PAYMENT_NOT_COMPLETED")) !== null, "Pending payment blocks download (409)");
    const failedOrderId = await insertOrder({ paymentStatus: "failed" });
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: failedOrderId, productId: productId.toString() }), "ERR_PAYMENT_NOT_COMPLETED")) !== null, "Failed payment blocks download (409)");

    // Product not included in the order
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: otherProductId.toString() }), "ERR_ORDER_ITEM_NOT_FOUND")) !== null, "Product not in order rejected (404)");

    // Invalid IDs / tampered identifiers
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: "not-an-id", productId: productId.toString() }), "ERR_INVALID_ORDER_ID")) !== null, "Invalid order ID rejected (400)");
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: "tampered" }), "ERR_INVALID_PRODUCT_ID")) !== null, "Invalid product ID rejected (400)");
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: new mongoose.Types.ObjectId().toString(), productId: productId.toString() }), "ERR_ORDER_NOT_FOUND")) !== null, "Nonexistent (tampered) order ID rejected (404)");

    // Missing file reference
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: noFileProductId.toString() }), "ERR_FILE_NOT_AVAILABLE")) !== null, "Missing file reference rejected (404)");

    // Missing buyer identity
    assert((await expectAsyncError(() => authorizeProductDownload({ buyerId: "", orderId: paidOrderId, productId: productId.toString() }), "ERR_UNAUTHENTICATED")) !== null, "Missing authenticated buyer rejected (401)");

    // Documented policy: deactivated (soft-deleted) product stays downloadable for paid buyers
    await Product.collection.updateOne({ _id: productId }, { $set: { active: false } });
    const inactiveDownload = await authorizeProductDownload({ buyerId: BUYER, orderId: paidOrderId, productId: productId.toString() });
    assert(inactiveDownload.storageKey === "products/dl-test/file.pdf", "Soft-deleted product remains downloadable for a paid buyer (documented policy)");
    await Product.collection.updateOne({ _id: productId }, { $set: { active: true } });

    // ============================================================
    section = "C";
    console.log("\n=== C. Controller behavior ===");

    function mockReq({ user, params = {} } = {}) {
      return { user, params, body: {}, query: {} };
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

    const successRes = mockRes();
    await downloadOrderItem(mockReq({ user: { id: BUYER, role: "buyer" }, params: { orderId: paidOrderId, productId: productId.toString() } }), successRes);
    const downloadBody = successRes.body?.data?.download;
    assert(
      successRes.statusCode === 200 &&
        typeof downloadBody?.downloadUrl === "string" &&
        downloadBody.downloadUrl.startsWith("https://") &&
        downloadBody.downloadUrl.includes("X-Amz-Signature") &&
        downloadBody.expiresInSeconds === MAX_PRESIGNED_URL_EXPIRY_SECONDS,
      "Controller returns a short-lived signed download URL (200)"
    );
    // The signed URL inherently embeds the object path; the response must not
    // expose the storage key or bucket anywhere ELSE.
    const bodyWithoutSignedUrl = JSON.stringify({
      ...successRes.body,
      data: { download: { ...downloadBody, downloadUrl: "[redacted]" } },
    });
    assert(
      !bodyWithoutSignedUrl.includes("storageKey") &&
        !bodyWithoutSignedUrl.includes("products/dl-test") &&
        !bodyWithoutSignedUrl.includes("pixelmart-test-private-bucket"),
      "Controller response exposes no storage key or bucket outside the signed URL"
    );
    assert(!JSON.stringify(successRes.body).includes(TEST_SECRET), "Controller response contains no AWS secret");

    const foreignRes = mockRes();
    const foreignError = await expectAsyncError(
      () => downloadOrderItem(mockReq({ user: { id: OTHER_BUYER, role: "buyer" }, params: { orderId: paidOrderId, productId: productId.toString() } }), foreignRes),
      "ERR_ORDER_FORBIDDEN"
    );
    assert(foreignError !== null, "Controller rejects another buyer's order (403)");

    const anonymousRes = mockRes();
    const anonymousError = await expectAsyncError(
      () => downloadOrderItem(mockReq({ params: { orderId: paidOrderId, productId: productId.toString() } }), anonymousRes),
      "ERR_UNAUTHENTICATED"
    );
    assert(anonymousError !== null, "Controller rejects unauthenticated requests (401)");

    await Order.deleteMany({});
    await Product.deleteMany({});
  } finally {
    await Order.deleteMany({}).catch(() => {});
    await Product.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Download authorization test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available; database-backed tests were not run.");
}
console.log("Note: AWS S3 was NOT contacted. Presigning is computed offline with fake credentials;");
console.log("real S3 delivery remains untested.");
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
