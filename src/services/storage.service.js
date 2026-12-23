// Private object storage service for PixelMart digital product delivery.
// AWS S3 with short-lived presigned download URLs - the bucket stays private
// and no permanent public URL is ever generated.
//
// Security notes:
// - Object keys are server-controlled (stored on the Product document);
//   client input is never accepted as a storage key.
// - Credentials come from backend-only environment configuration and are
//   never logged or returned.
// - Generated URLs are never logged.

import { S3Client, HeadObjectCommand, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

/** Maximum presigned URL lifetime (5 minutes). */
export const MAX_PRESIGNED_URL_EXPIRY_SECONDS = 300;

/** Default presigned URL lifetime (5 minutes). */
export const DEFAULT_PRESIGNED_URL_EXPIRY_SECONDS = MAX_PRESIGNED_URL_EXPIRY_SECONDS;

/**
 * Validate a server-controlled S3 object key.
 * Rejects empty/malformed keys and anything that looks like a URL,
 * an absolute path, or a traversal attempt.
 *
 * @param {unknown} key
 * @returns {boolean}
 */
export function isValidObjectKey(key) {
  if (typeof key !== "string") return false;
  if (key.length === 0 || key.length > 1024) return false;
  if (key !== key.trim()) return false;
  if (key.includes("://")) return false; // never accept URLs
  if (key.startsWith("/") || key.endsWith("/")) return false;
  if (key.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(key)) return false;
  const segments = key.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return false;
  return true;
}

/** Sanitize a display file name for the Content-Disposition header. */
function sanitizeFileName(fileName, fallback = "download") {
  if (typeof fileName !== "string") return fallback;
  const cleaned = fileName
    .replace(/[\u0000-\u001f\u007f"\\/]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return cleaned || fallback;
}

function assertObjectKey(key) {
  if (!isValidObjectKey(key)) {
    throw new AppError(500, "Invalid storage object reference", "ERR_INVALID_STORAGE_KEY");
  }
}

function requireStorageConfig(config) {
  if (!config || config.isReady !== true) {
    throw new AppError(503, "Private file storage is not configured", "ERR_STORAGE_UNAVAILABLE");
  }
}

/**
 * Create a storage service.
 *
 * @param {object} [options]
 * @param {object} [options.config] - Storage config (env.storage shape)
 * @param {object} [options.s3Client] - Injectable S3 client (tests)
 * @param {Function} [options.presign] - Injectable presign function (tests)
 */
export function createStorageService({
  config = env.storage,
  s3Client = null,
  presign = getSignedUrl,
} = {}) {
  let client = s3Client;

  function getClient() {
    requireStorageConfig(config);
    if (!client) {
      client = new S3Client({
        region: config.region,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        forcePathStyle: config.forcePathStyle === true,
      });
    }
    return client;
  }

  /**
   * Read metadata for a private object.
   * @param {string} key - Server-controlled object key
   */
  async function getPrivateObjectMetadata(key) {
    requireStorageConfig(config);
    assertObjectKey(key);
    try {
      const result = await getClient().send(
        new HeadObjectCommand({ Bucket: config.bucket, Key: key })
      );
      return {
        contentLength: typeof result.ContentLength === "number" ? result.ContentLength : null,
        contentType: typeof result.ContentType === "string" ? result.ContentType : null,
        etag: typeof result.ETag === "string" ? result.ETag : null,
      };
    } catch {
      // Never include the underlying error (may contain request details).
      throw new AppError(502, "Could not read the stored file", "ERR_STORAGE_READ_FAILED");
    }
  }

  /**
   * Generate a short-lived presigned GET URL for a private object.
   *
   * @param {object} args
   * @param {string} args.key - Server-controlled object key
   * @param {number} [args.expiresIn] - Seconds (1..300)
   * @param {string} [args.fileName] - Download file name
   * @param {string} [args.contentType] - MIME type
   */
  async function generatePresignedDownloadUrl({
    key,
    expiresIn = DEFAULT_PRESIGNED_URL_EXPIRY_SECONDS,
    fileName,
    contentType,
  } = {}) {
    requireStorageConfig(config);
    assertObjectKey(key);

    if (!Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_PRESIGNED_URL_EXPIRY_SECONDS) {
      throw new AppError(
        400,
        `Invalid download link expiry: must be between 1 and ${MAX_PRESIGNED_URL_EXPIRY_SECONDS} seconds`,
        "ERR_INVALID_EXPIRY"
      );
    }

    const command = new GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${sanitizeFileName(fileName)}"`,
      ...(typeof contentType === "string" && contentType ? { ResponseContentType: contentType } : {}),
    });

    try {
      const url = await presign(getClient(), command, { expiresIn });
      return {
        url,
        expiresInSeconds: expiresIn,
        expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, "Could not generate a download link", "ERR_STORAGE_PRESIGN_FAILED");
    }
  }

  /**
   * Generate a short-lived presigned PUT URL for a private object upload.
   * The object key is always server-controlled. No public ACL is applied:
   * the bucket stays private and the object is only reachable through a
   * signed URL.
   *
   * @param {object} args
   * @param {string} args.key - Server-controlled object key
   * @param {string} args.contentType - MIME type enforced on the upload
   * @param {number} [args.expiresIn] - Seconds (1..300)
   */
  async function generatePresignedUploadUrl({ key, contentType, expiresIn = MAX_PRESIGNED_URL_EXPIRY_SECONDS } = {}) {
    requireStorageConfig(config);
    assertObjectKey(key);

    if (typeof contentType !== "string" || contentType.trim() === "") {
      throw new AppError(400, "Upload content type is required", "ERR_INVALID_CONTENT_TYPE");
    }
    if (!Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_PRESIGNED_URL_EXPIRY_SECONDS) {
      throw new AppError(
        400,
        `Invalid upload URL expiry: must be between 1 and ${MAX_PRESIGNED_URL_EXPIRY_SECONDS} seconds`,
        "ERR_INVALID_EXPIRY"
      );
    }

    const command = new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ContentType: contentType,
      // No ACL field: objects inherit the private bucket policy.
    });

    try {
      const url = await presign(getClient(), command, { expiresIn });
      return {
        url,
        objectKey: key,
        contentType,
        expiresInSeconds: expiresIn,
        expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, "Could not generate an upload link", "ERR_STORAGE_PRESIGN_FAILED");
    }
  }

  /**
   * Delete a private object. Used ONLY for image cleanup after a successful
   * database update - never for digital product files.
   * @param {string} key - Server-controlled object key
   */
  async function deletePrivateObject(key) {
    requireStorageConfig(config);
    assertObjectKey(key);
    try {
      await getClient().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
      return { deleted: true };
    } catch {
      throw new AppError(502, "Could not delete the stored object", "ERR_STORAGE_DELETE_FAILED");
    }
  }

  return { getPrivateObjectMetadata, generatePresignedDownloadUrl, generatePresignedUploadUrl, deletePrivateObject };
}

let defaultStorageService = null;

/** Lazily created storage service backed by the process environment. */
export function getStorageService() {
  if (!defaultStorageService) {
    defaultStorageService = createStorageService();
  }
  return defaultStorageService;
}
