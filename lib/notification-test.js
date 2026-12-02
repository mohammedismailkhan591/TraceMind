export const NOTIFICATION_TEST_KINDS = ["5_days", "24_hours", "7_hours", "1_hour", "at_deadline"];
export const NOTIFICATION_TEST_CHANNELS = ["in_app", "push", "email", "enabled"];

export function selectNotificationTestChannels(channel, enabled) {
  if (!NOTIFICATION_TEST_CHANNELS.includes(channel)) throw new Error("Invalid notification test channel.");
  const available = ["in_app", "push", "email"];
  if (channel === "enabled") return available.filter((name) => enabled[name]);
  return [channel];
}

export function buildNotificationTestContent(kind, label, id) {
  if (!NOTIFICATION_TEST_KINDS.includes(kind)) throw new Error("Invalid notification test kind.");
  if (typeof id !== "string" || !id) throw new Error("A unique test identifier is required.");
  const title = `TraceMind test · ${label}`;
  return {
    title,
    message: `Development test for the ${label} reminder. This did not change or process a real reminder.`,
    pushTag: `dev-test-${id}`,
    emailIdempotencyKey: `tracemind-dev-notification-test-${id}`,
  };
}
