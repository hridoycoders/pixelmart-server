// AI provider client for PixelMart (backend-only, OpenAI-compatible API).
//
// Security:
// - The API key is only sent in the Authorization header to the provider.
// - The key is never logged and never included in returned data or errors.
// - No automatic retries (avoids uncontrolled provider cost).
// - Bounded request timeout via AbortController.

import { env } from "../config/env.js";

export const DEFAULT_AI_TIMEOUT_MS = 10000;

/** AI provider transport/response error (never contains credentials). */
export class AiProviderError extends Error {
  constructor(code, message, { ambiguous = false } = {}) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.ambiguous = ambiguous;
  }
}

/**
 * Create an AI client.
 *
 * @param {object} [options]
 * @param {Function} [options.fetchImpl] - fetch implementation (injectable for tests)
 * @param {number} [options.timeoutMs] - request timeout
 * @param {object} [options.config] - AI config (env.ai shape)
 */
export function createAiClient({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_AI_TIMEOUT_MS,
  config = env.ai,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("A fetch implementation is required for the AI client");
  }

  return {
    /**
     * Run a chat completion and return the raw text content.
     *
     * @param {object} args
     * @param {string} args.system - System instruction
     * @param {string} args.user - User content (untrusted marketplace data included as data)
     * @param {number} [args.maxTokens]
     * @returns {Promise<string>} Model output text (UNTRUSTED - callers must validate)
     */
    async complete({ system, user, maxTokens = 800 }) {
      if (!config || config.isReady !== true) {
        throw new AiProviderError("AI_NOT_CONFIGURED", "AI provider is not configured");
      }
      if (typeof system !== "string" || typeof user !== "string") {
        throw new AiProviderError("AI_INVALID_REQUEST", "Prompt content is required");
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let response;
      try {
        response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            temperature: 0.2,
            max_tokens: maxTokens,
            response_format: { type: "json_object" },
          }),
          signal: controller.signal,
        });
      } catch (error) {
        const timedOut = error?.name === "AbortError";
        throw new AiProviderError(
          timedOut ? "AI_TIMEOUT" : "AI_NETWORK_ERROR",
          timedOut ? `AI provider timed out after ${timeoutMs}ms` : "AI provider request failed",
          { ambiguous: true }
        );
      } finally {
        clearTimeout(timer);
      }

      if (!response || typeof response.ok !== "boolean") {
        throw new AiProviderError("AI_INVALID_RESPONSE", "AI provider returned an invalid HTTP response");
      }
      if (!response.ok) {
        throw new AiProviderError("AI_HTTP_ERROR", `AI provider responded with HTTP status ${response.status}`, {
          ambiguous: response.status >= 500,
        });
      }

      let data;
      try {
        data = await response.json();
      } catch {
        throw new AiProviderError("AI_INVALID_RESPONSE", "AI provider returned invalid JSON");
      }

      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new AiProviderError("AI_INVALID_RESPONSE", "AI provider returned a malformed response");
      }

      return content;
    },
  };
}
