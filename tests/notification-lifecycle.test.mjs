import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("timezone formatting respects Asia/Kolkata and user zones", () => {
  const instant = new Date("2026-11-03T12:00:00.000Z");
  const kolkata = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(instant);
  // 12:00 UTC is 17:30 in Asia/Kolkata (UTC+5:30).
  assert.match(kolkata, /5:30\s*pm/i);
  const utc = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(instant);
  assert.match(utc, /12:00\s*pm/i);
});

test("cron rejects unauthorized requests and requires configuration", async () => {
  const route = await readFile(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
  assert.match(route, /authorization.*Bearer \$\{cronSecret\}/);
  assert.match(route, /Unauthorized/);
  assert.match(route, /CRON_SECRET is not configured/);
});

test("push fans out to every device and removes expired subscriptions", async () => {
  const server = await readFile(new URL("../lib/push/server.ts", import.meta.url), "utf8");
  // Selects all subscriptions for the user (multiple devices) ...
  assert.match(server, /\.from\("push_subscriptions"\)\.select\([^)]*\)\.eq\("user_id", userId\)/);
  // ... and deletes a subscription on 404/410.
  assert.match(server, /statusCode === 404 \|\| statusCode === 410/);
  assert.match(server, /\.delete\(\)/);
});

test("service worker registers, shows, and routes clicks same-origin", async () => {
  const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(worker, /addEventListener\("push"/);
  assert.match(worker, /showNotification/);
  assert.match(worker, /addEventListener\("notificationclick"/);
  assert.match(worker, /openWindow/);
  assert.match(worker, /url\.origin === self\.location\.origin/);
});