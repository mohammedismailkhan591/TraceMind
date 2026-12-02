import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildDeadlineReminderSchedule,
  formatTimeRemaining,
  getReminderWindow,
  isDeadlineReminderEligible,
  sendIdempotentReminderEmail,
  shouldSendDeadlineEmail,
} from "../lib/deadline-reminders.js";

const now = new Date("2026-11-03T12:00:00.000Z");

test("a future deadline creates only reminder windows that are still ahead", () => {
  const schedule = buildDeadlineReminderSchedule("2026-11-05T12:00:00.000Z", now);
  assert.deepEqual(schedule.map(({ kind }) => kind), ["24_hours", "7_hours", "1_hour", "at_deadline"]);
});

test("a deadline less than 24 hours away omits the retrospective 24-hour reminder", () => {
  const schedule = buildDeadlineReminderSchedule("2026-11-04T06:00:00.000Z", now);
  assert.deepEqual(schedule.map(({ kind }) => kind), ["7_hours", "1_hour", "at_deadline"]);
});

test("missing, invalid, or expired deadlines create no schedule", () => {
  assert.deepEqual(buildDeadlineReminderSchedule(null, now), []);
  assert.deepEqual(buildDeadlineReminderSchedule("not-a-date", now), []);
  assert.deepEqual(buildDeadlineReminderSchedule("2026-11-03T11:59:00.000Z", now), []);
});

test("the reminder schedule changes with the saved deadline", () => {
  const before = buildDeadlineReminderSchedule("2026-11-05T12:00:00.000Z", now);
  const after = buildDeadlineReminderSchedule("2026-11-06T12:00:00.000Z", now);
  assert.notEqual(before[0].reminderAt, after[0].reminderAt);
  assert.equal(new Date(after[0].reminderAt).getTime() - new Date(before[0].reminderAt).getTime(), 24 * 60 * 60 * 1000);
});

test("completed, deleted, changed, or expired deadline reminders are ineligible", () => {
  const valid = { kind: "7_hours", deadline: "2026-11-03T19:00:00.000Z", reminderAt: "2026-11-03T12:00:00.000Z" };
  assert.equal(isDeadlineReminderEligible(valid, now), true);
  assert.equal(isDeadlineReminderEligible({ ...valid, completed: true }, now), false);
  assert.equal(isDeadlineReminderEligible({ ...valid, deadline: null }, now), false);
  assert.equal(isDeadlineReminderEligible({ ...valid, deadline: "2026-11-03T21:00:00.000Z" }, now), false);
  assert.equal(isDeadlineReminderEligible({ ...valid, deadline: "2026-11-03T11:00:00.000Z" }, now), false);
});

test("the three reminder intervals resolve to 24, 7, and 1 hours", () => {
  assert.equal(getReminderWindow("5_days").offsetMs, 5 * 24 * 60 * 60 * 1000);
  assert.equal(getReminderWindow("24_hours").offsetMs, 24 * 60 * 60 * 1000);
  assert.equal(getReminderWindow("7_hours").offsetMs, 7 * 60 * 60 * 1000);
  assert.equal(getReminderWindow("1_hour").offsetMs, 60 * 60 * 1000);
});

test("five-day, 24-hour, seven-hour, one-hour, and deadline triggers are scheduled", () => {
  const deadline = "2026-11-10T12:00:00.000Z";
  const schedule = buildDeadlineReminderSchedule(deadline, "2026-11-03T12:00:00.000Z");
  assert.deepEqual(schedule.map((item) => item.kind), ["5_days", "24_hours", "7_hours", "1_hour", "at_deadline"]);
  assert.equal(schedule[0].reminderAt, "2026-11-05T12:00:00.000Z");
  assert.equal(schedule.at(-1).reminderAt, deadline);
});

test("deadline trigger tolerates scheduler delay up to 24 hours, then skips overdue reminders", () => {
  const reminder = { kind: "at_deadline", deadline: "2026-11-03T12:00:00.000Z", reminderAt: "2026-11-03T12:00:00.000Z" };
  assert.equal(isDeadlineReminderEligible(reminder, "2026-11-03T12:30:00.000Z"), true);
  assert.equal(isDeadlineReminderEligible(reminder, "2026-11-04T12:01:00.000Z"), false);
});

test("email is sent only when both email and deadline reminder preferences are enabled", () => {
  assert.equal(shouldSendDeadlineEmail({ email_notifications: true, deadline_reminders: true }), true);
  assert.equal(shouldSendDeadlineEmail({ email_notifications: false, deadline_reminders: true }), false);
  assert.equal(shouldSendDeadlineEmail({ email_notifications: true, deadline_reminders: false }), false);
  assert.equal(shouldSendDeadlineEmail(null), true);
});

test("time remaining is formatted from the actual send time", () => {
  assert.equal(formatTimeRemaining("2026-11-03T20:00:00.000Z", now), "8 hours");
});

test("Resend requests use a stable idempotency key and report provider failures", async () => {
  let requestOptions;
  await sendIdempotentReminderEmail({
    apiKey: "server-test-key",
    from: "TraceMind <reminders@example.com>",
    to: "owner@example.com",
    reminderId: "reminder-123",
    title: "Interview",
    html: "<p>Reminder</p>",
    fetchImpl: async (_url, options) => {
      requestOptions = options;
      return { ok: true, json: async () => ({ id: "email-123" }) };
    },
  });
  assert.equal(requestOptions.headers["Idempotency-Key"], "tracemind-deadline-reminder-reminder-123");
  assert.equal(requestOptions.headers.Authorization, "Bearer server-test-key");

  await assert.rejects(
    sendIdempotentReminderEmail({
      apiKey: "server-test-key",
      from: "TraceMind <reminders@example.com>",
      to: "owner@example.com",
      reminderId: "reminder-failed",
      title: "Interview",
      html: "<p>Reminder</p>",
      fetchImpl: async () => ({ ok: false, status: 422, json: async () => ({ message: "Rejected" }) }),
    }),
    /Rejected/,
  );
});

test("database migration enforces one reminder and notification per interval/reminder", async () => {
  const migration = await readFile(new URL("../supabase/deadline-email-reminders.sql", import.meta.url), "utf8");
  assert.match(migration, /create unique index if not exists reminders_user_memory_kind_unique/i);
  assert.match(migration, /create unique index if not exists notifications_reminder_id_unique/i);
});

test("cron claims reminders with a conditional pending-state update for concurrent runs", async () => {
  const route = await readFile(new URL("../app/api/cron/reminders/route.ts", import.meta.url), "utf8");
  assert.match(route, /\.eq\("notification_status", "pending"\)\s*\.select\("id"\)/);
  assert.match(route, /notification_status: "processing", notification_claimed_at: nowIso/);
});
