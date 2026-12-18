import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { env } from "./env.js";

/**
 * Creates the Better Auth instance backed by the official MongoDB adapter.
 *
 * - Uses the supported default database-backed sessions persisted in `sessions`
 *   (no unsupported `storeSessionInDatabase` option).
 * - Keeps string user IDs and maps Better Auth models to the documented
 *   application collections.
 * - Role and seller-application fields are server-controlled (`input: false`),
 *   so clients cannot assign themselves elevated roles during registration.
 */
export function createAuth(db) {
  if (!db) {
    throw new Error("createAuth requires a connected MongoDB Db instance.");
  }

  return betterAuth({
    secret: env.betterAuthSecret,
    baseURL: env.betterAuthUrl,
    trustedOrigins: [...env.clientOrigins],
    user: {
      modelName: "users",
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: false,
        },
        sellerApplication: {
          type: "string",
          required: false,
          defaultValue: null,
          input: false,
        },
        isBlocked: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    session: {
      modelName: "sessions",
    },
    account: {
      modelName: "accounts",
    },
    emailAndPassword: {
      enabled: true,
    },
    database: mongodbAdapter(db),
  });
}
