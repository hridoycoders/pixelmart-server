// Download controller for PixelMart.
// Serves short-lived presigned URLs for purchased digital products.
// Never returns storage keys, bucket names or credentials - only the signed
// URL (which the browser uses) and its expiry metadata.

import { AppError } from "../utils/AppError.js";
import { success } from "../utils/ResponseHandler.js";
import { authorizeProductDownload } from "../services/download-authorization.service.js";
import {
  getStorageService,
  MAX_PRESIGNED_URL_EXPIRY_SECONDS,
} from "../services/storage.service.js";

/**
 * GET /api/buyer/orders/:orderId/items/:productId/download
 * Requires: authenticated Buyer, not blocked (route middleware).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export async function downloadOrderItem(req, res) {
  const buyerId = req.user?.id;
  if (typeof buyerId !== "string" || buyerId.trim() === "") {
    throw new AppError(401, "Authenticated buyer is required", "ERR_UNAUTHENTICATED");
  }

  const { orderId, productId } = req.params;

  // Authorization: ownership, paid order, item snapshot, file availability.
  const authorization = await authorizeProductDownload({ buyerId, orderId, productId });

  // Short-lived presigned URL (5 minutes maximum).
  const storage = getStorageService();
  const presigned = await storage.generatePresignedDownloadUrl({
    key: authorization.storageKey,
    expiresIn: MAX_PRESIGNED_URL_EXPIRY_SECONDS,
    fileName: authorization.fileName,
    contentType: authorization.contentType,
  });

  // The URL is intentionally never logged.
  return success(
    res,
    200,
    {
      download: {
        downloadUrl: presigned.url,
        expiresInSeconds: presigned.expiresInSeconds,
        expiresAt: presigned.expiresAt,
        fileName: authorization.fileName,
      },
    },
    null,
    "Download link generated"
  );
}
