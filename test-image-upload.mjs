// Image upload & private image delivery tests (Phase 8).
// Run with: node test-image-upload.mjs
//
// AWS credentials below are OBVIOUSLY FAKE test values. Presigning is
// computed offline (no network request). Real S3 upload/download is NOT tested.

process.env.AWS_REGION = "us-east-1";
process.env.AWS_ACCESS_KEY_ID = "AKIATESTPHASE80000000";
process.env.AWS_SECRET_ACCESS_KEY = "phase8-fake-secret";
process.env.AWS_S3_BUCKET = "pixelmart-phase8-private-bucket";
process.env.AWS_S3_MAX_IMAGE_BYTES = "2097152"; // 2 MB for the oversize test

import mongoose from "mongoose";
import { Product } from "./src/models/product.model.js";
import { AppError } from "./src/utils/AppError.js";
import { requireRole, requireNotBlocked } from "./src/middleware/auth.mjs";

const { env } = await import("./src/config/env.js");
const { isValidObjectKey } = await import("./src/services/storage.service.js");
const { createImageUploadUrl, validateSellerImageKeys, updateProduct, cleanupRemovedImageKeys, setImageStorageForTests } = await import("./src/controllers/product.controller.js");
const { redirectProductImage, getProductImages, IMAGE_URL_EXPIRY_SECONDS } = await import("./src/controllers/productImage.controller.js");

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

function mockReq({ user, body = {}, params = {}, query = {} } = {}) {
  return { user, body, params, query };
}
function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    redirectedTo: null,
    headers: {},
    status(code) { res.statusCode = code; return res; },
    json(payload) { res.body = payload; return res; },
    redirect(code, url) { res.statusCode = code; res.redirectedTo = url; return res; },
    set(name, value) { res.headers[name] = value; return res; },
  };
  return res;
}
async function call(handler, req) {
  const res = mockRes();
  await handler(req, res);
  return res;
}

const SELLER = "seller_phase8_test";
const OTHER_SELLER = "seller_phase8_other";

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
  assert((await runMiddleware(requireRole("seller"), guardReq({ id: "u_1", role })))?.statusCode === 403, `${role} rejected from image upload routes with 403`);
}
assert((await runMiddleware(requireNotBlocked(), guardReq({ id: SELLER, role: "seller", isBlocked: true })))?.statusCode === 403, "Blocked seller rejected from uploads");

// ============================================================
// B. IMAGE UPLOAD URL
// ============================================================
section = "B";
console.log("\n=== B. Image upload authorization ===");

let res = await call(createImageUploadUrl, mockReq({ user: { id: SELLER, role: "seller" }, body: { fileName: "cover.png", fileType: "png", fileSize: 1024, purpose: "thumbnail" } }));
const upload = res.body?.data?.upload;
assert(res.statusCode === 201 && typeof upload?.uploadUrl === "string" && upload.uploadUrl.includes("X-Amz-Signature"), "Presigned image upload URL generated");
assert(upload.objectKey.startsWith(`products/${SELLER}/images/`) && upload.objectKey.endsWith(".png"), "Image key is server-controlled under the seller image prefix");
assert(upload.headers?.["Content-Type"] === "image/png" && upload.expiresInSeconds <= 300, "Required upload headers and <=300s expiry returned");
assert(!JSON.stringify(res.body).includes("phase8-fake-secret"), "No AWS secret in the response");

for (const fileType of ["jpeg", "webp"]) {
  res = await call(createImageUploadUrl, mockReq({ user: { id: SELLER, role: "seller" }, body: { fileName: `x.${fileType}`, fileType, fileSize: 1024, purpose: "preview" } }));
  assert(res.statusCode === 201, `Image type ${fileType} accepted`);
}

for (const invalid of [
  { fileName: "evil.svg", fileType: "svg", fileSize: 100, purpose: "thumbnail" },
  { fileName: "evil.exe", fileType: "exe", fileSize: 100, purpose: "thumbnail" },
  { fileName: "x.png", fileType: "png", fileSize: 0, purpose: "thumbnail" },
  { fileName: "x.png", fileType: "png", fileSize: 100 },
  { fileName: "x.png", fileType: "png", fileSize: 100, purpose: "thumbnail", sellerId: "spoofed" },
]) {
  assert(
    (await expectError(() => call(createImageUploadUrl, mockReq({ user: { id: SELLER, role: "seller" }, body: invalid })), 400, "ERR_VALIDATION")) !== null,
    `Invalid image upload payload rejected (${JSON.stringify(invalid).slice(0, 55)}…)`
  );
}

// Oversized against the configured env limit (2 MB in this test).
assert(
  (await expectError(() => call(createImageUploadUrl, mockReq({ user: { id: SELLER, role: "seller" }, body: { fileName: "big.png", fileType: "png", fileSize: 3 * 1024 * 1024, purpose: "thumbnail" } })), 400, "ERR_IMAGE_TOO_LARGE")) !== null,
  "Image above the configured size limit rejected"
);

// ============================================================
// C. IMAGE KEY VALIDATION (mocked S3 metadata)
// ============================================================
section = "C";
console.log("\n=== C. Image key validation ===");

const ownerKey = `products/${SELLER}/images/11111111-1111-1111-1111-111111111111.png`;
const otherKey = `products/${OTHER_SELLER}/images/22222222-2222-2222-2222-222222222222.png`;

function mockStorage(overrides = {}) {
  return {
    async getPrivateObjectMetadata(key) {
      if (overrides[key] === "throw") throw new AppError(502, "Could not read the stored file", "ERR_STORAGE_READ_FAILED");
      return overrides[key] ?? { contentLength: 1024, contentType: "image/png", etag: '"x"' };
    },
  };
}

assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: otherKey, storage: mockStorage() }), 400, "ERR_INVALID_IMAGE_KEY")) !== null, "Another seller's image key rejected");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: "https://evil.example/x.png", storage: mockStorage() }), 400, "ERR_INVALID_IMAGE_KEY")) !== null, "URL rejected as an image key");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: `products/${SELLER}/images/../secret.png`, storage: mockStorage() }), 400, "ERR_INVALID_IMAGE_KEY")) !== null, "Traversal key rejected");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: `products/${SELLER}/images/a.pdf`, storage: mockStorage() }), 400, "ERR_INVALID_IMAGE_TYPE")) !== null, "Non-image extension rejected");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: ownerKey, storage: mockStorage({ [ownerKey]: "throw" }) }), 502, "ERR_STORAGE_READ_FAILED")) !== null, "S3 metadata lookup failure propagated safely");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: ownerKey, storage: mockStorage({ [ownerKey]: { contentLength: 50 * 1024 * 1024, contentType: "image/png" } }) }), 400, "ERR_IMAGE_TOO_LARGE")) !== null, "Oversized stored image rejected");
assert((await expectError(() => validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: ownerKey, storage: mockStorage({ [ownerKey]: { contentLength: 1024, contentType: "text/html" } }) }), 400, "ERR_INVALID_IMAGE_TYPE")) !== null, "Non-image stored content type rejected");

const validated = await validateSellerImageKeys({ sellerId: SELLER, thumbnailKey: ownerKey, previewImageKeys: [ownerKey], storage: mockStorage() });
assert(validated.thumbnailKey === ownerKey && validated.previewImageKeys.length === 1, "Valid seller-owned image keys accepted after metadata verification");

assert(isValidObjectKey("products/a/file.pdf") && !isValidObjectKey("https://bucket/x"), "Existing object-key security regression intact");

// ============================================================
// D. IMAGE DELIVERY (MongoDB + offline signing)
// ============================================================
section = "D";
console.log("\n=== D. Private image delivery ===");

let dbAvailable = false;
try {
  await mongoose.connect(env.mongodbUri || "mongodb://127.0.0.1:27017", {
    dbName: "pixelmart_image_delivery_test",
    serverSelectionTimeoutMS: 3000,
  });
  dbAvailable = true;
  console.log("Connected to MongoDB (test database: pixelmart_image_delivery_test)");
} catch (error) {
  console.log(`SKIPPED: MongoDB is not available (${error.message}).`);
  console.log("SKIPPED: Delivery tests were NOT run.");
}

if (dbAvailable) {
  try {
    await Product.deleteMany({});

    async function insertProduct(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Product.collection.insertOne({
        _id,
        seller: SELLER,
        title: "Image Test Product",
        shortDescription: "x",
        description: "Image delivery test product",
        price: 1000,
        category: new mongoose.Types.ObjectId(),
        tags: [],
        thumbnail: "/placeholder-thumbnail.svg",
        thumbnailKey: `products/${SELLER}/images/thumb.png`,
        previewImageKeys: [`products/${SELLER}/images/p1.png`, `products/${SELLER}/images/p2.png`],
        approvalStatus: "approved",
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id.toString();
    }

    const publicId = await insertProduct({});
    const pendingId = await insertProduct({ approvalStatus: "pending" });
    const legacyId = await insertProduct({ thumbnailKey: null, previewImageKeys: [] });

    res = await call(redirectProductImage, mockReq({ params: { productId: publicId, kind: "thumbnail" } }));
    assert(res.statusCode === 302 && res.redirectedTo.includes("X-Amz-Signature"), "Approved product thumbnail redirects to a signed URL");
    assert(res.redirectedTo.includes(`X-Amz-Expires=${IMAGE_URL_EXPIRY_SECONDS}`) && res.headers["Cache-Control"] === "no-store", "Signed image URL is short-lived and not cached");
    assert(!res.redirectedTo.includes("fileId") && res.redirectedTo.includes("pixelmart-phase8-private-bucket"), "Redirect only targets the configured private bucket");

    res = await call(redirectProductImage, mockReq({ params: { productId: publicId, kind: "preview-1" } }));
    assert(res.statusCode === 302 && res.redirectedTo.includes("X-Amz-Signature"), "Preview image redirects to a signed URL");
    assert((await expectError(() => call(redirectProductImage, mockReq({ params: { productId: publicId, kind: "preview-9" } })), 404, "ERR_IMAGE_NOT_FOUND")) !== null, "Out-of-range preview index rejected");
    assert((await expectError(() => call(redirectProductImage, mockReq({ params: { productId: publicId, kind: "../../etc/passwd" } })), 400, "ERR_INVALID_IMAGE_KIND")) !== null, "Arbitrary image kind rejected (no key access)");

    assert((await expectError(() => call(redirectProductImage, mockReq({ params: { productId: pendingId, kind: "thumbnail" } })), 404, "ERR_PRODUCT_NOT_FOUND")) !== null, "Pending product images are hidden from the public");
    res = await call(redirectProductImage, mockReq({ user: { id: SELLER, role: "seller" }, params: { productId: pendingId, kind: "thumbnail" } }));
    assert(res.statusCode === 302, "Seller can view their own pending product images");
    assert((await expectError(() => call(redirectProductImage, mockReq({ user: { id: OTHER_SELLER, role: "seller" }, params: { productId: pendingId, kind: "thumbnail" } })), 404, "ERR_PRODUCT_NOT_FOUND")) !== null, "Another seller cannot view pending product images");

    res = await call(redirectProductImage, mockReq({ params: { productId: legacyId, kind: "thumbnail" } }));
    assert(res.statusCode === 302 && res.redirectedTo === "/placeholder-thumbnail.svg", "Legacy product without a key falls back to the local placeholder");

    assert((await expectError(() => call(redirectProductImage, mockReq({ params: { productId: new mongoose.Types.ObjectId().toString(), kind: "thumbnail" } })), 404, "ERR_PRODUCT_NOT_FOUND")) !== null, "Unknown product returns 404");
    assert((await expectError(() => call(redirectProductImage, mockReq({ params: { productId: "bad-id", kind: "thumbnail" } })), 400, "ERR_INVALID_PRODUCT_ID")) !== null, "Invalid product ID rejected");

    res = await call(getProductImages, mockReq({ params: { productId: publicId } }));
    assert(
      res.body?.data?.images?.thumbnail?.url?.includes("X-Amz-Signature") &&
        res.body.data.images.previews.length === 2 &&
        res.body.data.images.previews.every((preview) => preview.expiresAt),
      "Images endpoint returns signed thumbnail and previews with expiry"
    );
    const redactedImages = JSON.stringify({
      ...res.body,
      data: {
        images: {
          ...res.body.data.images,
          thumbnail: res.body.data.images.thumbnail ? { ...res.body.data.images.thumbnail, url: "[redacted]" } : null,
          previews: res.body.data.images.previews.map((preview) => ({ ...preview, url: "[redacted]" })),
        },
      },
    });
    assert(!redactedImages.includes(`products/${SELLER}`) && !redactedImages.includes("thumbnailKey"), "Images response exposes no raw object keys outside the signed URLs");

    // ============================================================
    section = "E";
    console.log("\n=== E. Existing product image editing ===");

    let metadataBehavior = "valid";
    let deleteBehavior = "ok";
    const deletedKeys = [];
    setImageStorageForTests({
      async getPrivateObjectMetadata() {
        if (metadataBehavior === "missing") throw new AppError(502, "Could not read the stored file", "ERR_STORAGE_READ_FAILED");
        if (metadataBehavior === "wrong-mime") return { contentLength: 100, contentType: "text/html", etag: null };
        if (metadataBehavior === "oversized") return { contentLength: 50 * 1024 * 1024, contentType: "image/png", etag: null };
        return { contentLength: 1024, contentType: "image/png", etag: null };
      },
      async deletePrivateObject(key) {
        if (deleteBehavior === "fail") throw new AppError(502, "Could not delete the stored object", "ERR_STORAGE_DELETE_FAILED");
        deletedKeys.push(key);
        return { deleted: true };
      },
    });

    async function insertOwnedProduct(overrides = {}) {
      const _id = new mongoose.Types.ObjectId();
      await Product.collection.insertOne({
        _id,
        seller: SELLER,
        title: "Editable Product",
        shortDescription: "x",
        description: "Editable product description",
        price: 1000,
        category: new mongoose.Types.ObjectId(),
        tags: [],
        thumbnail: "/placeholder-thumbnail.svg",
        thumbnailKey: `products/${SELLER}/images/old-thumb.png`,
        previewImageKeys: [`products/${SELLER}/images/p-old-1.png`, `products/${SELLER}/images/p-old-2.png`],
        fileId: `products/${SELLER}/digital-file.pdf`,
        fileType: "pdf",
        approvalStatus: "approved",
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
      });
      return _id.toString();
    }

    const editId = await insertOwnedProduct();

    assert(
      (await expectError(() => call(updateProduct, mockReq({ user: { id: OTHER_SELLER, role: "seller" }, params: { id: editId }, body: { title: "Hijacked title" } })), 403)) !== null,
      "Another seller cannot edit the product (403)"
    );
    assert(
      (await expectError(() => call(updateProduct, mockReq({ user: { id: SELLER, role: "seller" }, params: { id: editId }, body: { thumbnailKey: otherKey } })), 400, "ERR_INVALID_IMAGE_KEY")) !== null,
      "Cross-seller image key injection rejected"
    );

    metadataBehavior = "missing";
    assert(
      (await expectError(() => call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { thumbnailKey: `products/${SELLER}/images/new-thumb.png` } })), 502, "ERR_STORAGE_READ_FAILED")) !== null,
      "Missing S3 object rejected"
    );
    metadataBehavior = "valid";
    assert((await Product.findById(editId).lean()).thumbnailKey === `products/${SELLER}/images/old-thumb.png`, "Failed validation preserves the old image");

    metadataBehavior = "wrong-mime";
    assert(
      (await expectError(() => call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { thumbnailKey: `products/${SELLER}/images/new-thumb.png` } })), 400, "ERR_INVALID_IMAGE_TYPE")) !== null,
      "Wrong stored MIME type rejected"
    );
    metadataBehavior = "oversized";
    assert(
      (await expectError(() => call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { thumbnailKey: `products/${SELLER}/images/new-thumb.png` } })), 400, "ERR_IMAGE_TOO_LARGE")) !== null,
      "Oversized stored image rejected"
    );
    metadataBehavior = "valid";

    assert(
      (await expectError(
        () => call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { previewImageKeys: Array.from({ length: 6 }, (_, i) => `products/${SELLER}/images/p-${i}.png`) } })),
        400,
        "ERR_VALIDATION"
      )) !== null,
      "More than 5 preview images rejected"
    );

    // Thumbnail replacement + preview removal with cleanup.
    deletedKeys.length = 0;
    const newThumbKey = `products/${SELLER}/images/new-thumb.png`;
    let editRes = await call(updateProduct, mockReq({
      user: { id: SELLER },
      params: { id: editId },
      body: { thumbnailKey: newThumbKey, previewImageKeys: [`products/${SELLER}/images/p-old-1.png`] },
    }));
    const editedDoc = await Product.findById(editId).lean();
    assert(editedDoc.thumbnailKey === newThumbKey && editedDoc.previewImageKeys.length === 1, "Thumbnail replaced and preview images updated");
    assert(
      deletedKeys.includes(`products/${SELLER}/images/old-thumb.png`) &&
        deletedKeys.includes(`products/${SELLER}/images/p-old-2.png`) &&
        !deletedKeys.includes(`products/${SELLER}/images/p-old-1.png`),
      "Removed images are cleaned up after the DB update; retained ones are kept"
    );
    assert(editedDoc.fileId === `products/${SELLER}/digital-file.pdf`, "Digital product file is untouched by image editing");
    assert(editRes.statusCode === 200, "Image edit returns success");

    // Still-referenced image is never deleted.
    const sharedKey = `products/${SELLER}/images/shared.png`;
    await Product.collection.updateOne({ _id: new mongoose.Types.ObjectId(editId) }, { $set: { thumbnailKey: sharedKey } });
    await insertOwnedProduct({ previewImageKeys: [sharedKey] });
    deletedKeys.length = 0;
    await call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { thumbnailKey: `products/${SELLER}/images/replaced-shared.png` } }));
    assert(!deletedKeys.includes(sharedKey), "Image still referenced by another product is not deleted");

    // Legacy product edit keeps working without images.
    const legacyEditId = await insertOwnedProduct({ thumbnailKey: null, previewImageKeys: [] });
    deletedKeys.length = 0;
    editRes = await call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: legacyEditId }, body: { title: "Legacy renamed" } }));
    assert(editRes.body.data.product.title === "Legacy renamed" && deletedKeys.length === 0, "Legacy product edits work without forcing images");

    // Failed database update performs no cleanup.
    deletedKeys.length = 0;
    const dbFailError = await expectError(
      () => call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { title: "x".repeat(300), thumbnailKey: `products/${SELLER}/images/another.png` } })),
      500
    );
    assert(dbFailError !== null && deletedKeys.length === 0, "Failed database update performs no S3 cleanup");

    // Failed S3 cleanup does not fail the update (orphan retained).
    deleteBehavior = "fail";
    editRes = await call(updateProduct, mockReq({ user: { id: SELLER }, params: { id: editId }, body: { thumbnailKey: `products/${SELLER}/images/final-thumb.png` } }));
    assert(editRes.statusCode === 200 && (await Product.findById(editId).lean()).thumbnailKey === `products/${SELLER}/images/final-thumb.png`, "Update succeeds even when S3 cleanup fails (orphan retained)");
    deleteBehavior = "ok";

    // Cleanup helper never deletes digital product files.
    const cleanupResults = await cleanupRemovedImageKeys({
      removedKeys: [`products/${SELLER}/digital-file.pdf`],
      storage: { deletePrivateObject: async () => { throw new Error("must not be called"); } },
      isReferenced: async () => false,
    });
    assert(cleanupResults[0].deleted === false && cleanupResults[0].reason === "not-an-image-key", "Image cleanup can never delete digital product files");

    await Product.deleteMany({});
  } finally {
    await Product.deleteMany({}).catch(() => {});
    await mongoose.disconnect();
  }
}

console.log("\n===================================");
console.log("Image upload/delivery test results");
console.log("===================================");
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (!dbAvailable) {
  console.log("Integration: SKIPPED - no MongoDB available.");
}
console.log("Note: AWS S3 was NOT contacted; presigning was computed offline with fake credentials.");
if (failed > 0) {
  console.log("Failures:");
  for (const f of failures) console.log(` - ${f}`);
  process.exitCode = 1;
} else {
  console.log("All executed tests passed.");
}
