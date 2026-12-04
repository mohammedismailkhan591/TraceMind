// Centralized, provider-agnostic notification delivery engine.
//
// This module is intentionally free of any I/O so it can be unit tested with
// mocked provider handlers. The cron route and the notification test route both
// delegate to these helpers so every channel shares one delivery contract:
//   - one channel failing never blocks another channel;
//   - permanent failures are classified and never retried forever;
//   - retries use bounded exponential backoff;
//   - a channel is only "sent" after its handler resolves successfully.

export const MAX_DELIVERY_ATTEMPTS = 5;

export const DELIVERY_STATUSES = Object.freeze([
  "pending",
  "processing",
  "sent",
  "delivered",
  "failed",
  "permanently_failed",
  "skipped",
  "bounced",
  "complained",
]);

const TERMINAL_STATUSES = new Set([
  "sent",
  "delivered",
  "skipped",
  "permanently_failed",
  "bounced",
  "complained",
]);

/**
 * Exponential backoff capped at 24 hours. `attempts` is the number of attempts
 * already made (0 for the first failure), so the first retry waits ~1 minute.
 */
export function computeRetryDelayMs(attempts, baseMs = 60 * 1000, maxMs = 24 * 60 * 60 * 1000) {
  const completed = Number.isFinite(attempts) && attempts > 0 ? Math.floor(attempts) : 0;
  const exponent = Math.max(0, completed - 1);
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

/**
 * Decide whether an error is permanent (do not retry) for a given channel.
 * Temporary = network/timeouts/rate limits/provider outages.
 */
export function isPermanentFailure(channel, error) {
  const status = error && (error.statusCode ?? error.status ?? error.code);
  if (channel === "push") {
    // 404/410 mean the subscription no longer exists; retrying cannot help.
    return status === 404 || status === 410;
  }
  if (channel === "email") {
    if (typeof status === "number") {
      if (status === 408 || status === 429) return false; // timeout / rate limited
      if (status >= 400 && status < 500) return true; // client error: bad address, rejected
    }
    return false;
  }
  return false;
}

/**
 * Whether a delivery row should be retried on a future cron tick.
 */
export function shouldRetryDelivery({ status, attempts, permanent, maxAttempts = MAX_DELIVERY_ATTEMPTS } = {}) {
  if (permanent) return false;
  if (TERMINAL_STATUSES.has(status)) return false;
  if (Number.isFinite(attempts) && attempts >= maxAttempts) return false;
  return status === "pending" || status === "failed" || status === "processing";
}

/**
 * Run every enabled channel independently. Each handler is invoked at most once
 * and its result (or classified failure) is recorded per channel. A thrown or
 * rejected handler never prevents the other channels from running.
 *
 * @param {object} params
 * @param {Record<string, boolean>} params.channels  e.g. { email: true, push: true, inApp: true }
 * @param {Record<string, (() => Promise<any>) | undefined>} params.handlers
 * @returns {Promise<Record<string, { status: string, permanent?: boolean, error?: string, detail?: any }>>}
 */
export async function runDeliveryChannels({ channels = {}, handlers = {} } = {}) {
  const results = {};
  await Promise.all(
    Object.entries(channels).map(async ([channel, enabled]) => {
      if (!enabled) {
        results[channel] = { status: "skipped", error: "Disabled by user preferences." };
        return;
      }
      const handler = handlers[channel];
      if (typeof handler !== "function") {
        results[channel] = { status: "skipped", error: "No delivery handler configured." };
        return;
      }
      try {
        const detail = await handler();
        results[channel] = { status: "sent", detail };
      } catch (error) {
        const permanent = isPermanentFailure(channel, error);
        results[channel] = {
          status: permanent ? "permanently_failed" : "failed",
          permanent,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }),
  );
  return results;
}

/**
 * Resolve the final reminder-level status from per-channel results. A reminder
 * is only fully "sent" when every enabled channel reached a terminal success or
 * a permanent/disabled outcome; otherwise it stays pending for retry.
 */
export function resolveReminderStatus(results) {
  const values = Object.values(results);
  if (values.length === 0) return "sent";
  const awaitingRetry = values.some((r) => r.status === "failed" || r.status === "pending" || r.status === "processing");
  return awaitingRetry ? "pending" : "sent";
}