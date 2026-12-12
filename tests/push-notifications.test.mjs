import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getVapidConfig, getVapidPublicKey, normalizePushSubscription } from "../lib/push/config.js";

test("VAPID configuration rejects missing values and invalid subjects", () => {
  assert.throws(() => getVapidConfig({}), /NEXT_PUBLIC_VAPID_PUBLIC_KEY/);
  const validKeys = { NEXT_PUBLIC_VAPID_PUBLIC_KEY: "A".repeat(87), VAPID_PRIVATE_KEY: "B".repeat(43), VAPID_SUBJECT: "mailto:alerts@example.com" };
  assert.equal(getVapidConfig(validKeys).subject, "mailto:alerts@example.com");
  assert.throws(() => getVapidConfig({ ...validKeys, VAPID_SUBJECT: "javascript:alert(1)" }), /VAPID_SUBJECT/);
  assert.throws(() => getVapidConfig({ ...validKeys, VAPID_PRIVATE_KEY: "short" }), /VAPID_PRIVATE_KEY/);
});

test("client-safe public key accessor returns null instead of throwing when unconfigured", () => {
  assert.equal(getVapidPublicKey({}), null);
  assert.equal(getVapidPublicKey({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "short" }), null);
  assert.equal(getVapidPublicKey({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "A".repeat(87) }), "A".repeat(87));
});

test("push subscription creation normalizes expiry and binds the authenticated user", () => {
  const now = new Date("2026-11-03T12:00:00.000Z");
  const row = normalizePushSubscription({ endpoint: "https://push.example/sub/123", expirationTime: 1793710800000, keys: { p256dh: "public", auth: "secret" } }, "user-a", now);
  assert.equal(row.user_id, "user-a");
  assert.equal(row.endpoint, "https://push.example/sub/123");
  assert.equal(row.updated_at, now.toISOString());
  assert.equal(row.expiration_time, new Date(1793710800000).toISOString());
});

test("repeat subscription updates retain the same owner and endpoint", () => {
  const existing = normalizePushSubscription({ endpoint: "https://push.example/sub/123", keys: { p256dh: "old-key", auth: "old-auth" } }, "user-a");
  const updated = normalizePushSubscription({ endpoint: "https://push.example/sub/123", keys: { p256dh: "new-key", auth: "new-auth" } }, "user-a");
  assert.equal(updated.endpoint, existing.endpoint);
  assert.equal(updated.user_id, existing.user_id);
  assert.equal(updated.p256dh, "new-key");
  assert.equal(updated.auth, "new-auth");
});

test("invalid and cross-origin insecure subscription endpoints are rejected", () => {
  assert.throws(() => normalizePushSubscription({ endpoint: "http://push.example/sub", keys: { p256dh: "p", auth: "a" } }, "user-a"), /endpoint/);
  assert.throws(() => normalizePushSubscription({ endpoint: "not-a-url", keys: { p256dh: "p", auth: "a" } }, "user-a"), /endpoint/);
  assert.throws(() => normalizePushSubscription({ endpoint: "https://push.example/sub", keys: {} }, "user-a"), /subscription/);
});

test("push subscription endpoints require an authenticated user and never accept a user id", async () => {
  const subscribe = await readFile(new URL("../app/api/push/subscribe/route.ts", import.meta.url), "utf8");
  const unsubscribe = await readFile(new URL("../app/api/push/unsubscribe/route.ts", import.meta.url), "utf8");
  assert.match(subscribe, /supabase\.auth\.getUser\(\)/);
  assert.match(subscribe, /normalizePushSubscription\(value, user\.id\)/);
  assert.match(subscribe, /owned\.user_id !== user\.id/);
  assert.match(unsubscribe, /supabase\.auth\.getUser\(\)/);
  assert.match(unsubscribe, /\.eq\("user_id", user\.id\)/);
});

test("expired push endpoints are deleted and click destinations remain same-origin paths", async () => {
  const server = await readFile(new URL("../lib/push/server.ts", import.meta.url), "utf8");
  const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(server, /statusCode === 404 \|\| statusCode === 410/);
  assert.match(server, /\.delete\(\)\.eq\("id", row\.id\)\.eq\("user_id", userId\)/);
  assert.match(worker, /function safePath/);
  assert.match(worker, /url\.origin === self\.location\.origin/);
  assert.match(worker, /notificationclick/);
});

test("Supabase migration protects stored subscriptions and adds each reminder interval", async () => {
  const migration = await readFile(new URL("../supabase/production-notifications.sql", import.meta.url), "utf8");
  assert.match(migration, /references auth\.users\(id\) on delete cascade/i);
  assert.match(migration, /endpoint text not null unique/i);
  assert.match(migration, /enable row level security/i);
  for (const trigger of ["5_days", "24_hours", "7_hours", "1_hour", "at_deadline"]) assert.ok(migration.includes(`'${trigger}'`));
  assert.match(migration, /notification_deliveries/);
});
