import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  MAX_DELIVERY_ATTEMPTS,
  computeRetryDelayMs,
  isPermanentFailure,
  shouldRetryDelivery,
  runDeliveryChannels,
  resolveReminderStatus,
} from "../lib/delivery-engine.js";

const ok = async () => ({ id: "provider-123" });
const boom = (message, statusCode) => {
  const error = new Error(message);
  if (statusCode) error.statusCode = statusCode;
  return async () => {
    throw error;
  };
};

test("email channel success is recorded as sent", async () => {
  const results = await runDeliveryChannels({ channels: { email: true }, handlers: { email: ok } });
  assert.equal(results.email.status, "sent");
  assert.deepEqual(results.email.detail, { id: "provider-123" });
});

test("push channel success is recorded as sent", async () => {
  const results = await runDeliveryChannels({ channels: { push: true }, handlers: { push: ok } });
  assert.equal(results.push.status, "sent");
});

test("in-app channel success is recorded as sent", async () => {
  const results = await runDeliveryChannels({ channels: { inApp: true }, handlers: { inApp: ok } });
  assert.equal(results.inApp.status, "sent");
});

test("email fails but push still succeeds (channel independence)", async () => {
  const results = await runDeliveryChannels({
    channels: { email: true, push: true },
    handlers: { email: boom("Resend down", 500), push: ok },
  });
  assert.equal(results.email.status, "failed");
  assert.equal(results.email.permanent, false);
  assert.equal(results.push.status, "sent");
});

test("push fails but email still succeeds (channel independence)", async () => {
  const results = await runDeliveryChannels({
    channels: { email: true, push: true },
    handlers: { email: ok, push: boom("push outage", 503) },
  });
  assert.equal(results.push.status, "failed");
  assert.equal(results.email.status, "sent");
});

test("both external channels fail without throwing", async () => {
  const results = await runDeliveryChannels({
    channels: { email: true, push: true },
    handlers: { email: boom("email down", 500), push: boom("push down", 500) },
  });
  assert.equal(results.email.status, "failed");
  assert.equal(results.push.status, "failed");
  assert.equal(resolveReminderStatus(results), "pending");
});

test("disabled channels are skipped and never invoke a handler", async () => {
  let called = false;
  const results = await runDeliveryChannels({
    channels: { email: false, push: true },
    handlers: { email: async () => { called = true; }, push: ok },
  });
  assert.equal(called, false);
  assert.equal(results.email.status, "skipped");
  assert.equal(results.push.status, "sent");
});

test("a channel without a handler is skipped, not failed", async () => {
  const results = await runDeliveryChannels({ channels: { email: true } });
  assert.equal(results.email.status, "skipped");
});

test("push 404/410 are permanent; 5xx are temporary", () => {
  assert.equal(isPermanentFailure("push", { statusCode: 404 }), true);
  assert.equal(isPermanentFailure("push", { statusCode: 410 }), true);
  assert.equal(isPermanentFailure("push", { statusCode: 500 }), false);
  assert.equal(isPermanentFailure("push", new Error("network")), false);
});

test("email 4xx are permanent except 408/429; 5xx are temporary", () => {
  assert.equal(isPermanentFailure("email", { statusCode: 422 }), true);
  assert.equal(isPermanentFailure("email", { statusCode: 400 }), true);
  assert.equal(isPermanentFailure("email", { statusCode: 429 }), false);
  assert.equal(isPermanentFailure("email", { statusCode: 408 }), false);
  assert.equal(isPermanentFailure("email", { statusCode: 500 }), false);
});

test("retry backoff is exponential and capped at 24h", () => {
  assert.equal(computeRetryDelayMs(0), 60 * 1000);
  assert.equal(computeRetryDelayMs(1), 60 * 1000);
  assert.equal(computeRetryDelayMs(2), 2 * 60 * 1000);
  assert.equal(computeRetryDelayMs(3), 4 * 60 * 1000);
  assert.equal(computeRetryDelayMs(99), 24 * 60 * 60 * 1000);
});

test("retries are bounded by MAX_DELIVERY_ATTEMPTS and stop on terminal states", () => {
  assert.equal(shouldRetryDelivery({ status: "failed", attempts: 0 }), true);
  assert.equal(shouldRetryDelivery({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS - 1 }), true);
  assert.equal(shouldRetryDelivery({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS }), false);
  assert.equal(shouldRetryDelivery({ status: "failed", attempts: 0, permanent: true }), false);
  assert.equal(shouldRetryDelivery({ status: "sent", attempts: 0 }), false);
  assert.equal(shouldRetryDelivery({ status: "permanently_failed", attempts: 0 }), false);
  assert.equal(shouldRetryDelivery({ status: "skipped", attempts: 0 }), false);
});

test("reminder resolves to sent only when no channel awaits retry", () => {
  assert.equal(resolveReminderStatus({ email: { status: "sent" }, push: { status: "skipped" } }), "sent");
  assert.equal(resolveReminderStatus({ email: { status: "sent" }, push: { status: "failed" } }), "pending");
  assert.equal(resolveReminderStatus({ email: { status: "permanently_failed" }, push: { status: "sent" } }), "sent");
});

test("cron uses bounded retries, permanent classification, and email suppression", async () => {
  const route = await readFile(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
  assert.match(route, /MAX_DELIVERY_ATTEMPTS/);
  assert.match(route, /computeRetryDelayMs/);
  assert.match(route, /isPermanentFailure/);
  assert.match(route, /attempts\.lt\.\$\{MAX_DELIVERY_ATTEMPTS\}/);
  assert.match(route, /email_suppressed/);
  assert.match(route, /provider_message_id/);
  assert.match(route, /permanently_failed/);
});

test("migration adds provider message id, full statuses, and suppression flag", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20261203_notification_delivery_reliability.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /provider_message_id/);
  assert.match(migration, /email_suppressed/);
  for (const status of ["delivered", "permanently_failed", "bounced", "complained"]) {
    assert.ok(migration.includes(`'${status}'`), `missing status ${status}`);
  }
});

test("Resend webhook verifies signatures and records delivery outcomes", async () => {
  const route = await readFile(new URL("../app/api/webhooks/resend/route.ts", import.meta.url), "utf8");
  assert.match(route, /verifySvixSignature/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /email\.delivered/);
  assert.match(route, /email\.bounced/);
  assert.match(route, /email\.complained/);
  assert.match(route, /email_suppressed/);
});

test("an external scheduler exists because Vercel Hobby only runs daily crons", async () => {
  const workflow = await readFile(new URL("../.github/workflows/reminders.yml", import.meta.url), "utf8");
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /\/api\/cron\/reminders/);
  assert.match(workflow, /CRON_SECRET/);
  const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(vercel.crons) && vercel.crons.length > 0);
});