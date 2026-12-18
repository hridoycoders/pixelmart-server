import dotenv from "dotenv";

dotenv.config({ quiet: true });

function parsePort(value, fallback) {
  if (value === undefined || value === "") {
    return fallback;
  }

  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: "${value}". Expected an integer between 1 and 65535.`);
  }

  return port;
}

function parseOrigins(value, fallback) {
  const raw = value?.trim() || fallback;
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseNodeEnv(value) {
  const nodeEnv = value?.trim() || "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error(`Invalid NODE_ENV value: "${value}". Expected development, test, or production.`);
  }
  return nodeEnv;
}

const nodeEnv = parseNodeEnv(process.env.NODE_ENV);
const port = parsePort(process.env.PORT, 5000);
const serverPublicUrl =
  process.env.SERVER_PUBLIC_URL?.trim().replace(/\/+$/, "") || `http://localhost:${port}`;

/**
 * Server-only configuration for Phase 1 infrastructure.
 * Never import this module into client-side code and never log secret values.
 */
export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === "production",
  port,
  mongodbUri: process.env.MONGODB_URI?.trim() || "",
  betterAuthSecret: process.env.BETTER_AUTH_SECRET?.trim() || "",
  betterAuthUrl: process.env.BETTER_AUTH_URL?.trim().replace(/\/+$/, "") || `http://localhost:${port}`,
  clientOrigins: Object.freeze(parseOrigins(process.env.CLIENT_ORIGIN, "http://localhost:3000")),
  serverPublicUrl,
});
