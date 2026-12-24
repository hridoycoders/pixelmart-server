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

function normalizeOrigin(entry) {
  if (entry === "*") {
    throw new Error(
      'Invalid CLIENT_ORIGIN: wildcard "*" is not allowed when credentials are enabled. List explicit http(s) origins instead.',
    );
  }

  let url;
  try {
    url = new URL(entry);
  } catch {
    throw new Error(
      "Invalid CLIENT_ORIGIN entry: expected an explicit http(s) origin such as https://example.com.",
    );
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Invalid CLIENT_ORIGIN entry: only http(s) origins are supported.");
  }
  if (url.username || url.password) {
    throw new Error("Invalid CLIENT_ORIGIN entry: origins must not contain credentials.");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Invalid CLIENT_ORIGIN entry: expected an origin without a path, query, or hash.");
  }

  return url.origin;
}

function parseOrigins(value, fallback) {
  const raw = value?.trim() || fallback;
  const entries = raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new Error("Invalid CLIENT_ORIGIN: at least one explicit http(s) origin is required.");
  }

  // Deduplicate normalized origins so CORS and Better Auth share the same allowlist.
  return [...new Set(entries.map(normalizeOrigin))];
}

function parseNodeEnv(value) {
  const nodeEnv = value?.trim() || "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error(`Invalid NODE_ENV value: "${value}". Expected development, test, or production.`);
  }
  // In production mode, localhost origins are rejected to prevent accidental
  // deployment with development defaults. Origins must be explicit https URLs.
  if (nodeEnv === "production") {
    const defaultLocalhostPatterns = [
      "http://localhost",
      "http://127.0.0.1",
      "http:://localhost",
    ];
    const isLocalhost = defaultLocalhostPatterns.some((pattern) =>
      process.env.CLIENT_ORIGIN?.includes(pattern) ||
        process.env.SERVER_PUBLIC_URL?.includes(pattern)
    );
    if (isLocalhost) {
      throw new Error(
        "Production mode requires explicit CLIENT_ORIGIN and SERVER_PUBLIC_URL " +
          "that are not localhost URLs. Set these in your .env before running " +
          "in production mode.",
      );
    }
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
function parseSslcommerzBoolean(value, fallback = false) {
  if (value === undefined || value === "") {
    return fallback;
  }
  const lower = value.trim().toLowerCase();
  if (lower === "true") return true;
  if (lower === "false") return false;
  throw new Error(`Invalid SSLCOMMERZ_IS_SANDBOX value: "${value}". Expected "true" or "false".`);
}

function parseSslcommerzStoreId(value) {
  if (value === undefined || value === "") {
    return ""; // optional, empty means not configured
  }
  return value.trim();
}

function parseSslcommerzStorePassword(value) {
  if (value === undefined || value === "") {
    return ""; // optional, empty means not configured
  }
  return value.trim();
}

function parseSslcommerzUrl(value, fallback) {
  if (value === undefined || value === "") {
    return fallback;
  }
  try {
    new URL(value);
    return value;
  } catch {
    throw new Error(`Invalid SSLCOMMERZ URL: "${value}". Must be a valid http(s) URL.`);
  }
}

/**
 * Parse an optional frontend redirect URL. Empty when not configured -
 * callers must not hardcode a frontend URL.
 */
function parseOptionalHttpUrl(value, name) {
  if (value === undefined || value === "") {
    return "";
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Invalid ${name}: expected an explicit http(s) URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Invalid ${name}: only http(s) URLs are supported.`);
  }
  return url.toString();
}

/**
 * Validate SSLCOMMERZ configuration.
 * Returns an object with the parsed config.
 * Configuration is optional — server starts even when credentials are absent.
 * In production mode, callback URLs must use https:// (not localhost).
 */
function getSslcommerzConfig() {
  const isValidConfig = (
    parseSslcommerzStoreId(process.env.SSLCOMMERZ_STORE_ID) !== "" ||
    parseSslcommerzStorePassword(process.env.SSLCOMMERZ_STORE_PASSWORD) !== ""
  );

  const returnUrl = parseSslcommerzUrl(process.env.SSLCOMMERZ_RETURN_URL, "http://localhost:5000/api/payment/success");
  const failUrl = parseSslcommerzUrl(process.env.SSLCOMMERZ_FAIL_URL, "http://localhost:5000/api/payment/failure");
  const cancelUrl = parseSslcommerzUrl(process.env.SSLCOMMERZ_CANCEL_URL, "http://localhost:5000/api/payment/cancel");
  const ipnUrl = parseSslcommerzUrl(process.env.SSLCOMMERZ_IPN_URL, "http://localhost:5000/api/payment/ipn");

  // In production mode, reject localhost callback URLs
  if (process.env.NODE_ENV === "production") {
    const localhostPatterns = ["http://localhost", "http://127.0.0.1"];
    const productionUrlPatterns = ["https://"];
    const hasLocalhost = localhostPatterns.some((pattern) =>
      [returnUrl, failUrl, cancelUrl, ipnUrl].some((url) => url.includes(pattern)),
    );
    const hasHttps = [returnUrl, failUrl, cancelUrl, ipnUrl].every((url) => productionUrlPatterns.some((p) => url.includes(p)));
    if (hasLocalhost && !hasHttps) {
      throw new Error(
        "Production mode requires HTTPS callback URLs for SSLCOMMERZ. " +
          "All RETURN_URL, FAIL_URL, CANCEL_URL, and IPN_URL must use https:// " +
          "and point to your production domain.",
      );
    }
  }

  return Object.freeze({
    storeId: parseSslcommerzStoreId(process.env.SSLCOMMERZ_STORE_ID),
    storePassword: parseSslcommerzStorePassword(process.env.SSLCOMMERZ_STORE_PASSWORD),
    isSandbox: parseSslcommerzBoolean(process.env.SSLCOMMERZ_IS_SANDBOX, true),
    returnUrl,
    failUrl,
    cancelUrl,
    ipnUrl,
    // Configuration readiness: true only when both store ID and store password are provided
    isReady: isValidConfig,
  });
}

const sslcommerzConfig = getSslcommerzConfig();

// ---- Private object storage (AWS S3) for digital product delivery ----
// Optional: unrelated API startup must not depend on storage credentials.
function parseBooleanFlag(value, name, fallback = false) {
  if (value === undefined || value === "") {
    return fallback;
  }
  const lower = value.trim().toLowerCase();
  if (lower === "true") return true;
  if (lower === "false") return false;
  throw new Error(`Invalid ${name}: "${value}". Expected "true" or "false".`);
}

function parsePositiveInt(value, name, fallback) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name}: expected a positive integer.`);
  }
  return parsed;
}

const storageRegion = process.env.AWS_REGION?.trim() || "";
const storageAccessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim() || "";
const storageSecretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim() || "";
const storageBucket = process.env.AWS_S3_BUCKET?.trim() || "";

// Never expose credentials: only non-secret values are returned by toString.
const storageConfig = Object.freeze({
  region: storageRegion,
  accessKeyId: storageAccessKeyId,
  secretAccessKey: storageSecretAccessKey,
  bucket: storageBucket,
  forcePathStyle: parseBooleanFlag(process.env.AWS_S3_FORCE_PATH_STYLE, "AWS_S3_FORCE_PATH_STYLE", false),
  // Configurable maximum image size for thumbnail/preview uploads (default 5 MB).
  maxImageBytes: parsePositiveInt(process.env.AWS_S3_MAX_IMAGE_BYTES, "AWS_S3_MAX_IMAGE_BYTES", 5 * 1024 * 1024),
  // Ready only when every required value is present.
  isReady: Boolean(storageRegion && storageAccessKeyId && storageSecretAccessKey && storageBucket),
  toString() {
    return `[storage region=${storageRegion || "unset"} bucket=${storageBucket ? "[configured]" : "unset"} ready=${Boolean(storageRegion && storageAccessKeyId && storageSecretAccessKey && storageBucket)}]`;
  },
});

// ---- AI recommendation provider (OpenAI-compatible; backend-only) ----
// Optional: the API starts without it; recommendation endpoints then return 503.
const aiApiKey = process.env.OPENAI_API_KEY?.trim() || "";
const aiModel = process.env.OPENAI_MODEL?.trim() || "";
const aiBaseUrl = (process.env.OPENAI_BASE_URL?.trim().replace(/\/+$/, "")) || "https://api.openai.com/v1";

const aiConfig = Object.freeze({
  apiKey: aiApiKey,
  model: aiModel,
  baseUrl: aiBaseUrl,
  isReady: Boolean(aiApiKey && aiModel),
  // Never expose the API key through stringification.
  toString() {
    return `[ai baseUrl=${aiBaseUrl} model=${aiModel || "unset"} ready=${Boolean(aiApiKey && aiModel)}]`;
  },
});

// Sandbox gateway endpoints per official SSLCOMMERZ documentation
// Sandbox: https://sandbox.sslcommerz.com
// Production: https://securepay.sslcommerz.com
const SSLCOMMERZ_SANDBOX_BASE = "https://sandbox.sslcommerz.com";
const SSLCOMMERZ_PRODUCTION_BASE = "https://securepay.sslcommerz.com";

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === "production",
  port,
  mongodbUri: process.env.MONGODB_URI?.trim() || "",
  betterAuthSecret: process.env.BETTER_AUTH_SECRET?.trim() || "",
  betterAuthUrl: process.env.BETTER_AUTH_URL?.trim().replace(/\/+$/, "") || `http://localhost:${port}`,
  clientOrigins: Object.freeze(parseOrigins(process.env.CLIENT_ORIGIN, "http://localhost:3000")),
  serverPublicUrl,
  // SSLCOMMERZ payment configuration (optional; does not affect server startup)
  sslcommerz: sslcommerzConfig,
  // Private S3 storage for digital product delivery (optional; never public).
  storage: storageConfig,
  // AI recommendation provider (optional; backend-only key).
  ai: aiConfig,
  // Optional frontend result pages. Empty when not configured: callbacks then
  // return safe JSON instead of redirecting. Never hardcode a frontend URL.
  paymentResultUrls: Object.freeze({
    success: parseOptionalHttpUrl(process.env.CLIENT_PAYMENT_SUCCESS_URL, "CLIENT_PAYMENT_SUCCESS_URL"),
    failure: parseOptionalHttpUrl(process.env.CLIENT_PAYMENT_FAILURE_URL, "CLIENT_PAYMENT_FAILURE_URL"),
    cancel: parseOptionalHttpUrl(process.env.CLIENT_PAYMENT_CANCEL_URL, "CLIENT_PAYMENT_CANCEL_URL"),
  }),
  // Production validation summary: lists any configuration that is missing
  // or using development defaults that must be changed before deployment.
  productionValidation: {
    nextPublicApiUrl: process.env.NEXT_PUBLIC_API_URL?.includes("localhost")
      ? "Must set NEXT_PUBLIC_API_URL to production HTTPS URL"
      : "configured",
    clientOrigin: process.env.CLIENT_ORIGIN?.includes("localhost")
      ? "Must set CLIENT_ORIGIN to production domain"
      : "configured",
    serverPublicUrl: process.env.SERVER_PUBLIC_URL?.includes("localhost")
      ? "Must set SERVER_PUBLIC_URL to production domain"
      : "configured",
    sslcommerzStoreId: parseSslcommerzStoreId(process.env.SSLCOMMERZ_STORE_ID) === ""
      ? "Must set SSLCOMMERZ_STORE_ID for payment functionality"
      : "configured",
    sslcommerzStorePassword: parseSslcommerzStorePassword(process.env.SSLCOMMERZ_STORE_PASSWORD) === ""
      ? "Must set SSLCOMMERZ_STORE_PASSWORD for payment functionality"
      : "configured",
  },
});
