import test from "node:test";
import assert from "node:assert/strict";
import { buildNotificationTestContent, selectNotificationTestChannels } from "../lib/notification-test.js";

test("all enabled channels selects only enabled notification channels", () => {
  assert.deepEqual(selectNotificationTestChannels("enabled", { in_app: true, push: false, email: true }), ["in_app", "email"]);
});

test("a specifically selected test channel can be targeted independently", () => {
  assert.deepEqual(selectNotificationTestChannels("push", { in_app: false, push: false, email: false }), ["push"]);
});

test("test content has separate unique identifiers and clearly marks itself", () => {
  const content = buildNotificationTestContent("5_days", "5 days before", "test-123");
  assert.match(content.title, /TraceMind test/);
  assert.match(content.message, /did not change or process a real reminder/);
  assert.match(content.pushTag, /^dev-test-/);
  assert.match(content.emailIdempotencyKey, /^tracemind-dev-notification-test-/);
});

test("invalid kinds and channels are rejected", () => {
  assert.throws(() => buildNotificationTestContent("unknown", "test", "id"), /Invalid/);
  assert.throws(() => selectNotificationTestChannels("unknown", {}), /Invalid/);
});
