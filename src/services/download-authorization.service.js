// Download authorization service for PixelMart (backend-only).
// Decides whether a Buyer may download a purchased digital product.
//
// The buyer ID always comes from the verified Better Auth session; nothing in
// this service trusts client-provided identities, payment statuses or amounts.
//
// Policy for unavailable products (documented):
// - A soft-deleted / deactivated product with a valid file reference remains
//   downloadable for buyers who already paid (access was purchased; the
//   `active` flag governs storefront visibility, not owned downloads).
// - A missing product document or a missing file reference makes the file
//   unavailable (404).

import mongoose from "mongoose";
import { Order } from "../models/order.model.js";
import { Product } from "../models/product.model.js";
import { AppError } from "../utils/AppError.js";

const MIME_BY_EXTENSION = Object.freeze({
  pdf: "application/pdf",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  wav: "audio/wav",
  epub: "application/epub+zip",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
});

/** Build a safe download file name from the product title and file type. */
function buildFileName(title, fileType) {
  const base = (typeof title === "string" ? title : "download")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "download";
  const extension = typeof fileType === "string" ? fileType.trim().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  return extension ? `${base}.${extension}` : base;
}

/**
 * Authorize a product download for the authenticated buyer.
 *
 * @param {object} input
 * @param {string} input.buyerId - Verified Better Auth user ID (from session)
 * @param {string} input.orderId - Order ID from the route
 * @param {string} input.productId - Product ID from the route
 * @returns {Promise<{ orderId: string, productId: string, storageKey: string, fileName: string, contentType: string }>}
 * @throws {AppError} 401/400/403/404/409 depending on the failure
 */
export async function authorizeProductDownload({ buyerId, orderId, productId }) {
  if (typeof buyerId !== "string" || buyerId.trim() === "") {
    throw new AppError(401, "Authenticated buyer is required", "ERR_UNAUTHENTICATED");
  }
  if (!mongoose.isValidObjectId(orderId)) {
    throw new AppError(400, "Invalid order ID", "ERR_INVALID_ORDER_ID");
  }
  if (!mongoose.isValidObjectId(productId)) {
    throw new AppError(400, "Invalid product ID", "ERR_INVALID_PRODUCT_ID");
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError(404, "Order not found", "ERR_ORDER_NOT_FOUND");
  }

  if (order.buyer !== buyerId) {
    throw new AppError(403, "You do not own this order", "ERR_ORDER_FORBIDDEN");
  }

  // Only a verified, completed payment unlocks downloads.
  if (order.paymentStatus !== "completed") {
    throw new AppError(409, "Payment for this order is not completed", "ERR_PAYMENT_NOT_COMPLETED");
  }

  // The product must be part of the immutable order item snapshot.
  const orderItem = (order.items || []).find(
    (item) => String(item.product) === String(productId)
  );
  if (!orderItem) {
    throw new AppError(404, "Order item not found", "ERR_ORDER_ITEM_NOT_FOUND");
  }

  // Resolve the file reference from the current Product document (the order
  // snapshot stores the product identity; the file reference lives on the
  // product and is server-controlled).
  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError(404, "Product not found", "ERR_PRODUCT_NOT_FOUND");
  }

  const storageKey = typeof product.fileId === "string" ? product.fileId.trim() : "";
  if (!storageKey) {
    throw new AppError(404, "File is not available for this product", "ERR_FILE_NOT_AVAILABLE");
  }

  const fileType = typeof product.fileType === "string" ? product.fileType : "";

  // Return only the minimum needed to sign a URL - never the whole document.
  return {
    orderId: String(order._id),
    productId: String(product._id),
    storageKey,
    fileName: buildFileName(product.title, fileType),
    contentType: MIME_BY_EXTENSION[fileType.toLowerCase()] || "application/octet-stream",
  };
}
