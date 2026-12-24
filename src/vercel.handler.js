/**
 * Vercel serverless function handler for PixelMart Express API.
 *
 * ESM-compatible. Vercel passes standard Node.js http.IncomingMessage as `req`
 * and http.ServerResponse as `res` to the default export function.
 *
 * This pattern:
 * - Creates the Express app via createApp() on first invocation
 * - Caches MongoDB connection and Better Auth across warm invocations
 * - Does NOT call app.listen() or http.createServer() — Vercel manages the runtime
 * - Forwards the request to the Express app
 */
import { createApp } from "./app.js";
import { createAuth } from "./config/auth.js";
import {
  connectDatabase,
  isDatabaseConfigured,
  getNativeDb,
  getDatabaseStatus,
} from "./config/database.js";
import { env } from "./config/env.js";

// Module-level cache for MongoDB connection and auth instance.
// Persists across warm Vercel invocations (serverless keep-alive).
let cachedDb = null;
let cachedAuth = null;
let cachedApp = null;

/**
 * Initialize the Express app and MongoDB connection once.
 * Returns the Express app instance.
 */
async function initApp() {
  // Return cached app if already initialized.
  if (cachedApp) return cachedApp;

  // Create the Express app with all routes, middleware, and error handlers.
  const app = createApp();

  // If a database is configured, connect and create Better Auth instance.
  if (isDatabaseConfigured()) {
    await connectDatabase().then(() => {
      const db = getNativeDb();

      if (db && env.betterAuthSecret) {
        try {
          const authInstance = createAuth(db);
          cachedAuth = authInstance;
          global.betterAuthInstance = authInstance;
          console.log("[auth] Better Auth instance created and mounted (vercel handler)");
        } catch (error) {
          console.error("[auth] Failed to create Better Auth instance:", error.message);
        }
      }

      // Cache the db for future health checks and route usage.
      cachedDb = db;
    }).catch((err) => {
      console.error("[database] MongoDB connection error:", err.message);
    });
  }

  // Cache the app so subsequent invocations reuse it.
  cachedApp = app;

  return app;
}

/**
 * Vercel serverless default export.
 * Vercel passes standard Node.js http.IncomingMessage as `req`
 * and http.ServerResponse as `res` to the default export function.
 *
 * Does NOT call app.listen() or http.createServer().
 * Forwards the request to the Express app.
 */
export default async function handler(req, res) {
  // Initialize the app and DB connection on first invocation.
  await initApp();

  // Forward the request to the Express app.
  // The Express app will handle routing, middleware, and error handling.
  // Vercel provides standard Node.js http.IncomingMessage as `req`
 * and http.ServerResponse as `res`.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app(req, res);
}