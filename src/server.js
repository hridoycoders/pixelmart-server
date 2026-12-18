import http from "node:http";
import { createApp } from "./app.js";
import { createAuth } from "./config/auth.js";
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
  getNativeDb,
  isDatabaseConfigured,
} from "./config/database.js";
import { env } from "./config/env.js";

async function start() {
  let auth = null;

  if (isDatabaseConfigured()) {
    await connectDatabase();
    const db = getNativeDb();

    if (db && env.betterAuthSecret) {
      auth = createAuth(db);
    } else if (db) {
      console.warn("[auth] BETTER_AUTH_SECRET is not set; Better Auth handler is not mounted.");
    }
  } else {
    console.warn("[database] MONGODB_URI is not set; starting without a database connection.");
  }

  const app = createApp({ auth });
  const server = http.createServer(app);

  server.on("error", (error) => {
    console.error("[server] Failed to start:", error.message);
    process.exit(1);
  });

  server.listen(env.port, () => {
    console.log(`[server] PixelMart API listening on http://localhost:${env.port} (${env.nodeEnv})`);
    console.log(`[database] status: ${getDatabaseStatus()}`);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[server] ${signal} received; shutting down.`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((error) => {
  console.error("[server] Unexpected startup failure:", error);
  process.exit(1);
});
