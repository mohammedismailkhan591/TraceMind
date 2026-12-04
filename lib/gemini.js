"use strict";

/**
 * Gemini generateContent fallback orchestration.
 *
 * Pure and dependency-injectable so it can be unit tested without network
 * access. Never logs or returns the API key.
 *
 * Fallback tiers:
 *   1. Primary model
 *   2. Secondary model
 *   3. Deterministic extraction (handled by the caller when this returns ok:false)
 */

const MODEL_UNAVAILABLE_RE =
  /model.*not.*available|not available|unsupported model|not found|unknown model|no longer available/i;

export function classifyGeminiError(status, providerMessage) {
  const message = typeof providerMessage === "string" ? providerMessage : "";
  if (status === 401 || status === 403) return "config";
  if (status === 404) return "model_unavailable";
  if (status === 400) {
    return MODEL_UNAVAILABLE_RE.test(message) ? "model_unavailable" : "bad_request";
  }
  if (status === 408) return "timeout";
  if (status === 413) return "too_large";
  if (status === 429) return "rate_limit";
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return "provider_error";
  }
  if (!status) return "timeout";
  return "unknown";
}

function isRetryableKind(kind) {
  return (
    kind === "rate_limit" ||
    kind === "provider_error" ||
    kind === "timeout"
  );
}

function extractRawText(body) {
  const parts = body && body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
}

function parseJsonLoose(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
}

/**
 * Attempt each model in order, retrying transient failures once per model.
 *
 * @param {object} opts
 * @param {string[]} opts.models
 * @param {string} opts.apiKey
 * @param {Array<Record<string, unknown>>} opts.parts
 * @param {Record<string, unknown>} [opts.generationConfig]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {number} [opts.timeoutMs]
 * @param {(ms:number)=>Promise<void>} [opts.sleep]
 * @param {number} [opts.maxAttemptsPerModel]
 * @returns {Promise<object>} outcome
 */
export async function callGeminiWithFallback(opts) {
  const models = Array.isArray(opts.models) ? opts.models.filter(Boolean) : [];
  const apiKey = opts.apiKey;
  const parts = Array.isArray(opts.parts) ? opts.parts : [];
  const generationConfig = opts.generationConfig || { responseMimeType: "application/json" };
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : 15000;
  const sleep = opts.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = typeof opts.maxAttemptsPerModel === "number" ? opts.maxAttemptsPerModel : 2;
  const attempts = [];

  for (const model of models) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const url =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":generateContent?key=" +
        encodeURIComponent(apiKey);

      let response;
      try {
        response = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        attempts.push({ model, status: -1, kind: "timeout" });
        if (attempt + 1 < maxAttempts) {
          await sleep(700);
          continue;
        }
        break;
      }

      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (response.ok) {
        const raw = extractRawText(body);
        const parsed = parseJsonLoose(raw);
        if (parsed) {
          return { ok: true, model, payload: parsed, attempts };
        }
        attempts.push({ model, status: response.status, kind: "invalid_json" });
        break;
      }

      const providerMessage =
        body && body.error && typeof body.error.message === "string" ? body.error.message : "";
      const kind = classifyGeminiError(response.status, providerMessage);
      attempts.push({ model, status: response.status, kind });

      if (kind === "config" || kind === "too_large" || kind === "bad_request") {
        return { ok: false, kind, status: response.status, attempts };
      }

      if (isRetryableKind(kind) && attempt + 1 < maxAttempts) {
        await sleep(700);
        continue;
      }
      break;
    }
  }

  const last = attempts.length ? attempts[attempts.length - 1] : null;
  return {
    ok: false,
    kind: last ? last.kind : "unknown",
    status: last ? last.status : undefined,
    attempts,
  };
}