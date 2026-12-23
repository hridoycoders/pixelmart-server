// SSLCOMMERZ gateway client for PixelMart (backend-only).
// Posts hosted-checkout session requests to the official SSLCOMMERZ v4 API.
//
// Official documentation: https://developer.sslcommerz.com/doc/v4/
// Official session endpoint (per documentation):
//   Sandbox:    https://sandbox.sslcommerz.com/gwprocess/v4/api.php
//   Production: https://securepay.sslcommerz.com/gwprocess/v4/api.php
//
// Security notes:
// - Store Password is only ever sent to SSLCOMMERZ, never logged and never
//   included in returned data or thrown error messages.
// - No silent retries: a retry could create duplicate gateway sessions.

import { env } from "../config/env.js";

/** Official SSLCOMMERZ v4 session endpoints. */
export const SSLCOMMERZ_SESSION_ENDPOINTS = Object.freeze({
  sandbox: "https://sandbox.sslcommerz.com/gwprocess/v4/api.php",
  production: "https://securepay.sslcommerz.com/gwprocess/v4/api.php",
});

/** Default request timeout for gateway calls. */
export const DEFAULT_GATEWAY_TIMEOUT_MS = 15000;

/**
 * Gateway transport error.
 * `ambiguous` is true when the gateway may have received the request
 * (timeout / network failure) - as opposed to a definitive rejection.
 */
export class GatewayError extends Error {
  constructor(code, message, { ambiguous = false } = {}) {
    super(message);
    this.name = "GatewayError";
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

/**
 * Select the documented session endpoint for the given mode.
 * @param {boolean} isSandbox
 * @returns {string}
 */
export function getSessionEndpoint(isSandbox) {
  return isSandbox
    ? SSLCOMMERZ_SESSION_ENDPOINTS.sandbox
    : SSLCOMMERZ_SESSION_ENDPOINTS.production;
}

/**
 * Create an SSLCOMMERZ client.
 *
 * @param {object} [options]
 * @param {Function} [options.fetchImpl] - fetch implementation (injectable for tests)
 * @param {number} [options.timeoutMs] - request timeout in milliseconds
 * @param {object} [options.config] - SSLCOMMERZ config (defaults to env.sslcommerz)
 * @returns {{ endpoint: string, createSession: (params: object) => Promise<object> }}
 */
export function createSslcommerzClient({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_GATEWAY_TIMEOUT_MS,
  config = env.sslcommerz,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("A fetch implementation is required for the SSLCOMMERZ client");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error("timeoutMs must be a positive integer");
  }

  const endpoint = getSessionEndpoint(Boolean(config?.isSandbox));

  return {
    endpoint,

    /**
     * POST a session request to SSLCOMMERZ.
     * Returns the parsed gateway JSON response (with any echoed
     * credential fields stripped). Does not retry.
     *
     * @param {object} params - Form parameters (must include store_id/store_passwd)
     * @returns {Promise<object>}
     * @throws {GatewayError} On timeout, network failure, non-2xx, or invalid JSON
     */
    async createSession(params) {
      if (!params || typeof params !== "object") {
        throw new GatewayError("GATEWAY_INVALID_REQUEST", "Session parameters are required");
      }

      const body = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === "") {
          continue;
        }
        body.append(key, String(value));
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: body.toString(),
          signal: controller.signal,
        });
      } catch (error) {
        const timedOut = error?.name === "AbortError";
        // The gateway may have received the request even though we got no response.
        throw new GatewayError(
          timedOut ? "GATEWAY_TIMEOUT" : "GATEWAY_NETWORK_ERROR",
          timedOut
            ? `SSLCOMMERZ request timed out after ${timeoutMs}ms`
            : "SSLCOMMERZ network request failed",
          { ambiguous: true }
        );
      } finally {
        clearTimeout(timer);
      }

      if (!response || typeof response.ok !== "boolean") {
        throw new GatewayError("GATEWAY_INVALID_RESPONSE", "SSLCOMMERZ returned an invalid HTTP response");
      }

      if (!response.ok) {
        // 4xx is a definitive rejection of the request; 5xx/3xx are ambiguous
        // (the gateway may or may not have processed the request).
        const definitive = response.status >= 400 && response.status < 500;
        throw new GatewayError(
          "GATEWAY_HTTP_ERROR",
          `SSLCOMMERZ responded with HTTP status ${response.status}`,
          { ambiguous: !definitive }
        );
      }

      let data;
      try {
        data = await response.json();
      } catch {
        // The request was sent and a response arrived, but it is unreadable.
        // The gateway may have created a session: treat as ambiguous.
        throw new GatewayError("GATEWAY_INVALID_RESPONSE", "SSLCOMMERZ returned invalid JSON", {
          ambiguous: true,
        });
      }

      if (!data || typeof data !== "object" || Array.isArray(data)) {
        // Same reasoning: a malformed body does not prove the gateway rejected
        // the request.
        throw new GatewayError("GATEWAY_INVALID_RESPONSE", "SSLCOMMERZ returned a malformed response", {
          ambiguous: true,
        });
      }

      // Defense in depth: never propagate echoed credential fields.
      const safe = { ...data };
      delete safe.store_passwd;
      delete safe.store_password;
      delete safe.storePasswd;

      return safe;
    },
  };
}
