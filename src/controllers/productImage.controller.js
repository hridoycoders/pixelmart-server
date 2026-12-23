// Product image delivery controller for PixelMart.
//
// All thumbnail/preview images stay in the PRIVATE bucket. The server issues
// short-lived presigned GET URLs; object keys are never accepted from the
// client - only a product ID and a constrained kind (thumbnail | preview-N).
//
// Trade-offs of presigned GET URLs:
// - They expire (120 s here) so browsers cannot cache images long-term; the
//   redirect route issues a fresh URL on every request.
// - The signed URL is short-lived but shareable during its lifetime - which is
//   acceptable for storefront imagery and never used for digital product files.
// - The redirect response is marked no-store so no stale signed URL is cached.

import mongoose from "mongoose";
import { Product } from "../models/product.model.js";
import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { getStorageService } from "../services/storage.service.js";

/** Presigned image URL lifetime (short-lived). */
export const IMAGE_URL_EXPIRY_SECONDS = 120;

/** Legacy fallback used only when no private image key exists. */
const PLACEHOLDER = "/placeholder-thumbnail.svg";

function parseKind(kind) {
  if (kind === "thumbnail") return { type: "thumbnail" };
  const match = /^preview-(\d+)$/.exec(typeof kind === "string" ? kind : "");
  if (match) return { type: "preview", index: Number(match[1]) };
  throw new AppError(400, "Invalid image kind", "ERR_INVALID_IMAGE_KIND");
}

/**
 * Load a product that the caller may view:
 * approved+active products are public; sellers may view their own products
 * in any status. Anything else is reported as not found (no disclosure).
 */
async function findVisibleProduct(productId, req) {
  if (!mongoose.isValidObjectId(productId)) {
    throw new AppError(400, "Invalid product ID", "ERR_INVALID_PRODUCT_ID");
  }
  const product = await Product.findById(productId).lean();
  if (!product) {
    throw new AppError(404, "Product not found", "ERR_PRODUCT_NOT_FOUND");
  }
  const isPublic = product.approvalStatus === "approved" && product.active === true;
  const isOwnSeller = req.user?.role === "seller" && req.user?.id === product.seller;
  if (!isPublic && !isOwnSeller) {
    throw new AppError(404, "Product not found", "ERR_PRODUCT_NOT_FOUND");
  }
  return product;
}

/**
 * GET /api/products/:productId/images
 * Returns short-lived presigned URLs for the thumbnail and previews.
 */
export async function getProductImages(req, res) {
  const product = await findVisibleProduct(req.params.productId, req);
  const storage = getStorageService();

  let thumbnail = null;
  if (product.thumbnailKey) {
    const signed = await storage.generatePresignedDownloadUrl({
      key: product.thumbnailKey,
      expiresIn: IMAGE_URL_EXPIRY_SECONDS,
    });
    thumbnail = { url: signed.url, expiresAt: signed.expiresAt };
  }

  const previews = [];
  for (const [index, key] of (product.previewImageKeys ?? []).entries()) {
    const signed = await storage.generatePresignedDownloadUrl({
      key,
      expiresIn: IMAGE_URL_EXPIRY_SECONDS,
    });
    previews.push({ index, url: signed.url, expiresAt: signed.expiresAt });
  }

  return success(
    res,
    200,
    { images: { thumbnail, previews, placeholder: PLACEHOLDER } },
    null,
    "Product images retrieved"
  );
}

/**
 * GET /api/products/:productId/image/:kind
 * 302-redirects to a fresh short-lived presigned URL (or a local placeholder
 * path when the product has no private image). Usable directly in <img>.
 */
export async function redirectProductImage(req, res) {
  const product = await findVisibleProduct(req.params.productId, req);
  const kind = parseKind(req.params.kind);

  const key =
    kind.type === "thumbnail"
      ? product.thumbnailKey
      : product.previewImageKeys?.[kind.index] ?? null;

  if (!key) {
    // Legacy fallback: only a local static path, never an external URL.
    if (kind.type === "thumbnail" && typeof product.thumbnail === "string" && product.thumbnail.startsWith("/")) {
      return res.redirect(302, product.thumbnail);
    }
    throw new AppError(404, "Image not found", "ERR_IMAGE_NOT_FOUND");
  }

  const storage = getStorageService();
  const signed = await storage.generatePresignedDownloadUrl({
    key,
    expiresIn: IMAGE_URL_EXPIRY_SECONDS,
  });

  // The signed URL is short-lived; never let a browser cache the redirect.
  res.set("Cache-Control", "no-store");
  return res.redirect(302, signed.url);
}
