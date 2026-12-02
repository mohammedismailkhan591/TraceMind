const WINDOWS = {
  "5_days": { label: "5 days before", offsetMs: 5 * 24 * 60 * 60 * 1000 },
  "at_deadline": { label: "at deadline", offsetMs: 0 },
  "24_hours": { label: "24 hours before", offsetMs: 24 * 60 * 60 * 1000 },
  "24h": { label: "24 hours before", offsetMs: 24 * 60 * 60 * 1000 },
  "7_hours": { label: "7 hours before", offsetMs: 7 * 60 * 60 * 1000 },
  "7h": { label: "7 hours before", offsetMs: 7 * 60 * 60 * 1000 },
  "1_hour": { label: "1 hour before", offsetMs: 60 * 60 * 1000 },
  "1h": { label: "1 hour before", offsetMs: 60 * 60 * 1000 },
};

export function getReminderWindow(kind) {
  return typeof kind === "string" ? WINDOWS[kind] || null : null;
}

export function buildDeadlineReminderSchedule(deadline, now = new Date()) {
  const deadlineTime = new Date(deadline).getTime();
  const nowTime = new Date(now).getTime();
  if (!Number.isFinite(deadlineTime) || !Number.isFinite(nowTime) || deadlineTime <= nowTime) return [];

  return Object.entries({ "5_days": WINDOWS["5_days"], "24_hours": WINDOWS["24_hours"], "7_hours": WINDOWS["7_hours"], "1_hour": WINDOWS["1_hour"], "at_deadline": WINDOWS["at_deadline"] })
    .map(([kind, window]) => ({
      kind,
      label: window.label,
      reminderAt: new Date(deadlineTime - window.offsetMs).toISOString(),
    }))
    .filter((reminder) => new Date(reminder.reminderAt).getTime() > nowTime);
}

export function isDeadlineReminderEligible(reminder, now = new Date()) {
  const window = getReminderWindow(reminder?.kind);
  const deadlineTime = new Date(reminder?.deadline).getTime();
  const reminderTime = new Date(reminder?.reminderAt).getTime();
  const nowTime = new Date(now).getTime();
  if (!window || reminder?.completed || !Number.isFinite(deadlineTime) || !Number.isFinite(reminderTime) || !Number.isFinite(nowTime)) return false;
  if (reminderTime > nowTime) return false;
  if (reminder?.kind === "at_deadline") return Math.abs(reminderTime - deadlineTime) < 1000 && nowTime - deadlineTime <= 24 * 60 * 60 * 1000;
  if (deadlineTime <= nowTime) return false;
  return Math.abs(reminderTime - (deadlineTime - window.offsetMs)) < 1000;
}

export function formatTimeRemaining(deadline, now = new Date()) {
  const remainingMs = new Date(deadline).getTime() - new Date(now).getTime();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "0 minutes";
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes && days === 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  return parts.join(" ");
}

export function shouldSendDeadlineEmail(preferences) {
  // Match notification_preferences column defaults for users who have not
  // saved a preferences row yet; an explicit false value always opts out.
  if (preferences == null) return true;
  return preferences?.email_notifications === true && preferences?.deadline_reminders === true;
}

export async function sendIdempotentReminderEmail({ apiKey, from, to, reminderId, title, html, fetchImpl = fetch }) {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `tracemind-deadline-reminder-${reminderId}`,
    },
    body: JSON.stringify({ from, to: [to], subject: `Reminder: ${title} deadline is approaching`, html }),
    signal: AbortSignal.timeout(15000),
  });
  const responseBody = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof responseBody?.message === "string"
      ? responseBody.message
      : `Resend returned HTTP ${response.status}`;
    throw new Error(message);
  }
  return responseBody;
}
