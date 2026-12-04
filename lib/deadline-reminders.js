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

/* =========================
   DETERMINISTIC RECOMMENDATIONS
   ========================= */

const RECOMMENDATIONS_BY_CATEGORY = {
  Internships: [
    "Prepare your latest resume",
    "Update your LinkedIn profile",
    "Create a LinkedIn post highlighting your projects",
    "Prepare a cover letter",
    "Review internship eligibility requirements",
    "Submit your application",
  ],
  Jobs: [
    "Prepare your latest resume",
    "Update your LinkedIn profile",
    "Create a LinkedIn post highlighting your projects",
    "Prepare a cover letter",
    "Review job eligibility requirements",
    "Submit your application",
  ],
  Scholarships: [
    "Check eligibility",
    "Collect required documents",
    "Prepare application",
    "Submit your application",
  ],
  Hackathons: [
    "Complete registration",
    "Find teammates",
    "Choose project idea",
    "Prepare project presentation",
  ],
  Competitions: [
    "Review competition rules",
    "Prepare entry",
    "Submit entry",
  ],
  Courses: [
    "Review syllabus",
    "Complete pending modules",
    "Finish assignments",
    "Complete final assessment",
  ],
};

export function recommendationsForCategory(category) {
  return Array.isArray(RECOMMENDATIONS_BY_CATEGORY[category])
    ? [...RECOMMENDATIONS_BY_CATEGORY[category]]
    : [];
}

// Combine saved (incomplete) action items with deterministic category
// recommendations. Saved items take priority; deduplicated by title.
// Never invents organization instructions, eligibility conditions, or links.
export function combineRecommendations(savedActionItems, category, limit = 8) {
  const saved = (savedActionItems || [])
    .filter((a) => a && a.title && String(a.title).trim())
    .map((a) => ({ title: String(a.title).trim(), source: "saved" }));
  const recommended = recommendationsForCategory(category).map(
    (title) => ({ title, source: "recommended" })
  );

  const seen = new Set();
  const combined = [];
  for (const item of [...saved, ...recommended]) {
    const key = item.title.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }
  return combined.slice(0, limit);
}

/* =========================
   REMINDER STAGE FOCUS
   ========================= */

export function stageFocus(kind) {
  switch (kind) {
    case "5_days":
      return "Focus on preparation and planning.";
    case "24_hours":
      return "Highlight incomplete tasks and urgent actions.";
    case "7_hours":
      return "Show the most important remaining tasks.";
    case "1_hour":
      return "Short, urgent checklist.";
    case "at_deadline":
      return "The deadline has arrived.";
    default:
      return "Prepare before the deadline.";
  }
}

/* =========================
   SMART EMAIL TEMPLATE
   ========================= */

function escapeHtml(value) {
  if (value == null) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function buildSmartEmailHtml(params) {
  const {
    title,
    category,
    deadline,
    timeRemaining,
    reminderLabel,
    memoryUrl,
    actionItems = [],
    recommendations = [],
    stage = "at_deadline",
    priority = "Medium",
    opportunityUrl,
    actionItemsUrl,
    siteOrigin = "",
  } = params;

  const escTitle = escapeHtml(title);
  const escCategory = escapeHtml(category || "Other");
  const escDeadline = escapeHtml(deadline || "Not set");
  const escTimeRemaining = escapeHtml(timeRemaining || "Now");
  const escLabel = escapeHtml(reminderLabel || "Scheduled reminder");
  const escStageFocus = escapeHtml(stageFocus(stage));
  const escPriority = escapeHtml(priority);
  const escMemoryUrl = escapeHtml(memoryUrl || "#");
  const escActionItemsUrl = escapeHtml(actionItemsUrl || "#");
  const escOpportunityUrl = opportunityUrl ? escapeHtml(opportunityUrl) : null;

  const priorityClass =
    priority === "High"
      ? "priorityHigh"
      : priority === "Low"
        ? "priorityLow"
        : "priorityMedium";

  const recommendationItems = recommendations
    .map(
      (item) => `<li style="margin:0 0 8px;padding:0 0 0 18px;font-size:14px;line-height:1.6;color:#374151;position:relative">
        <span style="position:absolute;left:0;top:2px;font-size:13px;color:${
          item.source === "saved" ? "#16a34a" : "#6753d8"
        };font-weight:700">${item.source === "saved" ? "\u2713" : "\u25B8"}</span>
        ${escapeHtml(item.title)}
      </li>`
    )
    .join("") || `<li style="margin:0 0 8px;padding:0 0 0 18px;font-size:14px;line-height:1.6;color:#6b7280;font-style:italic">No specific actions found. Review your saved memory for details.</li>`;

  const pendingItems = actionItems
    .map(
      (item) => `<li style="margin:0 0 8px;padding:0 0 0 18px;font-size:14px;line-height:1.6;color:#374151;position:relative">
        <span style="position:absolute;left:0;top:2px;font-size:13px;color:#16a34a;font-weight:700">&#10003;</span>
        ${escapeHtml(item.title)}
      </li>`
    )
    .join("") || `<li style="margin:0 0 8px;padding:0 0 0 18px;font-size:14px;line-height:1.6;color:#16a34a">No pending tasks &mdash; you&rsquo;re all set.</li>`;

  const buttonBase =
    "display:inline-block;margin:6px 8px 6px 0;padding:12px 22px;border-radius:10px;font-size:14px;font-weight:700;text-decoration:none;color:#fff;";

  const viewOpportunityButton = escOpportunityUrl
    ? `<a href="${escOpportunityUrl}" style="${buttonBase}background:#6753d8">View Opportunity</a>`
    : "";

  const viewActionItemsButton = `<a href="${escActionItemsUrl}" style="${buttonBase}background:#2563eb;border:1px solid #1d4ed8">View Action Items</a>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TraceMind deadline reminder</title></head>
<body style="margin:0;padding:0;background:#f5f4fb;font-family:Arial,Helvetica,sans-serif;color:#171522">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;margin:0 auto;background:#f5f4fb;padding:24px 12px">
    <tr>
      <td align="center" style="padding:0 0 24px">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="padding:22px 28px;background:#fff;border:1px solid #e9e6f3;border-radius:18px">
          <tr>
            <td>
              <div style="font-size:13px;font-weight:800;letter-spacing:1.8px;color:#6753d8;text-transform:uppercase">TRACEMIND</div>
              <div style="margin:26px 0 10px;color:#6753d8;font-size:12px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase">${escLabel} reminder</div>
              <h1 style="margin:0 0 14px;color:#171522;font-size:24px;line-height:1.3">Your deadline is approaching</h1>
              <p style="margin:0 0 20px;color:#666477;font-size:15px;line-height:1.7">Hello, your <strong style="color:#171522">${escTitle}</strong> deadline is approaching. Here&rsquo;s what to do next.</p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px">
                <tr>
                  <td style="padding:16px;background:#faf9fe;border:1px solid #ece9f7;border-radius:13px">
                    <div style="margin-bottom:6px;color:#858198;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase">Saved memory</div>
                    <div style="color:#211d32;font-size:17px;font-weight:750;line-height:1.5;overflow-wrap:anywhere">${escTitle}</div>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:12px">
                      <tr>
                        <td style="padding:2px 0;color:#666477;font-size:13px;line-height:1.8"><strong style="color:#342d4d">Category:</strong> ${escCategory}</td>
                      </tr>
                      <tr>
                        <td style="padding:2px 0;color:#666477;font-size:13px;line-height:1.8"><strong style="color:#342d4d">Deadline:</strong> ${escDeadline}</td>
                      </tr>
                      <tr>
                        <td style="padding:2px 0;color:#666477;font-size:13px;line-height:1.8"><strong style="color:#342d4d">Time remaining:</strong> ${escTimeRemaining}</td>
                      </tr>
                      <tr>
                        <td style="padding:2px 0;color:#666477;font-size:13px;line-height:1.8"><strong style="color:#342d4d">Priority:</strong> <span class="${priorityClass}" style="display:inline-block;padding:2px 8px;border-radius:6px;background:${priority === "High" ? "#fef3c7" : priority === "Low" ? "#e5e7eb" : "#dbeafe"};color:${priority === "High" ? "#92400e" : priority === "Low" ? "#374151" : "#1e40af"};font-size:11px;font-weight:700">${escPriority}</span></td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <div style="margin:0 0 14px;color:#6753d8;font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase">Your next actions</div>
              <ol style="margin:0 0 18px;padding:0 0 0 20px;color:#374151;font-size:14px;line-height:1.7">${recommendationItems}</ol>

              <div style="margin:0 0 14px;color:#6753d8;font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase">Pending tasks</div>
              <ul style="margin:0 0 18px;padding:0 0 0 20px;color:#374151;font-size:14px;line-height:1.7">${pendingItems}</ul>

              <div style="margin:0 0 16px;color:#666477;font-size:14px;line-height:1.7;color:#6753d8;font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:6px">Quick links</div>
              <div style="margin:0 0 20px">${viewOpportunityButton}${viewActionItemsButton}</div>

              <p style="margin:0;color:#666477;font-size:14px;line-height:1.7">${escStageFocus}</p>
              <p style="margin:26px 0 0;color:#9692a7;font-size:11px;line-height:1.6">You received this message because deadline email reminders are enabled in your TraceMind settings.</p>
              <p style="margin:16px 0 0;color:#9692a7;font-size:11px;line-height:1.6;text-align:center">TraceMind &mdash; Your memory, your opportunities, always on time.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body></html>`;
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
