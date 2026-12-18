import mongoose from "mongoose";
import { env } from "./env.js";

const CONNECT_TIMEOUT_MS = 5000;

/**
 * Redact connection strings from driver error messages before logging.
 */
function sanitizeErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb://[redacted]");
}

function redactMongoUri(uri) {
  return uri.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb://[redacted]");
}

export function isDatabaseConfigured() {
  return Boolean(env.mongodbUri);
}

/**
 * Truthful database state for health reporting.
 * Returns "not_configured" when MONGODB_URI is absent, "connected" only when
 * the driver has an active connection, and "disconnected" otherwise.
 */
export function getDatabaseStatus() {
  if (!isDatabaseConfigured()) {
    return "not_configured";
  }
  return mongoose.connection.readyState === 1 ? "connected" : "disconnected";
}

export function getNativeDb() {
  if (mongoose.connection.readyState !== 1) {
    return null;
  }
  return mongoose.connection.db ?? null;
}

/**
 * Attempts the initial MongoDB connection. A failed connection is reported and
 * does not expose credentials. The server can still start and report its real
 * database state through /api/health.
 */
export async function connectDatabase() {
  if (!isDatabaseConfigured()) {
    return { status: "not_configured" };
  }

  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS,
    });
    console.log(`[database] Connected to ${redactMongoUri(env.mongodbUri)}`);
    return { status: getDatabaseStatus() };
  } catch (error) {
    console.error(`[database] MongoDB connection failed: ${sanitizeErrorMessage(error)}`);
    return { status: getDatabaseStatus() };
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
