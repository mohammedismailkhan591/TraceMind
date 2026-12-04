import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendPushToUser } from "../../../../lib/push/server";
import {
  formatTimeRemaining,
  getReminderWindow,
  isDeadlineReminderEligible,
  sendIdempotentReminderEmail,
  shouldSendDeadlineEmail,
} from "../../../../lib/deadline-reminders.js";
import {
  MAX_DELIVERY_ATTEMPTS,
  computeRetryDelayMs,
  isPermanentFailure,
} from "../../../../lib/delivery-engine.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Reminder = {
  id: string;
  user_id: string;
  memory_id: string | null;
  title: string;
  reminder_at: string;
  deadline_at: string | null;
  reminder_kind: string | null;
  completed: boolean;
  notification_status: string;
};

type Memory = {
  id: string;
  user_id: string;
  title: string;
  category: string | null;
  deadline: string | null;
};

type NotificationPreferences = {
  email_notifications: boolean;
  deadline_reminders: boolean;
  timezone?: string;
  push_notifications?: boolean;
  in_app_notifications?: boolean;
  email_suppressed?: boolean;
};

const APP_TIME_ZONE = "Asia/Kolkata";
const CLAIM_TIMEOUT_MS = 15 * 60 * 1000;
const TERMINAL_DELIVERY_STATUSES = new Set([
  "sent",
  "delivered",
  "skipped",
  "permanently_failed",
  "bounced",
  "complained",
]);

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDeadline(value: string, timeZone = APP_TIME_ZONE) {
  try { new Intl.DateTimeFormat("en", { timeZone }); } catch { timeZone = APP_TIME_ZONE; }
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

function emailHtml(params: {
  title: string;
  category: string;
  deadline: string;
  timeRemaining: string;
  reminderLabel: string;
  memoryUrl: string;
}) {
  const title = escapeHtml(params.title);
  const category = escapeHtml(params.category);
  const deadline = escapeHtml(params.deadline);
  const timeRemaining = escapeHtml(params.timeRemaining);
  const reminderLabel = escapeHtml(params.reminderLabel);
  const memoryUrl = escapeHtml(params.memoryUrl);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TraceMind deadline reminder</title></head>
<body style="margin:0;padding:24px 12px;background:#f5f4fb;font-family:Arial,Helvetica,sans-serif;color:#171522">
  <div style="max-width:560px;margin:0 auto">
    <div style="padding:22px 28px;background:#fff;border:1px solid #e9e6f3;border-radius:18px">
      <div style="font-size:13px;font-weight:800;letter-spacing:1.8px;color:#6753d8">TRACEMIND</div>
      <div style="margin:26px 0 12px;color:#6753d8;font-size:12px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase">${reminderLabel} reminder</div>
      <h1 style="margin:0;color:#171522;font-size:26px;line-height:1.3">Your deadline is approaching</h1>
      <p style="margin:14px 0 22px;color:#666477;font-size:15px;line-height:1.7">Hello, this is a friendly reminder from TraceMind. Take a moment to review what you saved and plan your next step.</p>
      <div style="padding:18px;background:#faf9fe;border:1px solid #ece9f7;border-radius:13px">
        <div style="margin-bottom:7px;color:#858198;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase">Saved memory</div>
        <div style="color:#211d32;font-size:18px;font-weight:750;line-height:1.5;overflow-wrap:anywhere">${title}</div>
        <div style="margin-top:12px;color:#666477;font-size:13px;line-height:1.8"><strong style="color:#342d4d">Category:</strong> ${category}<br><strong style="color:#342d4d">Deadline:</strong> ${deadline}<br><strong style="color:#342d4d">Time remaining:</strong> ${timeRemaining}</div>
      </div>
      <p style="margin:20px 0;color:#666477;font-size:14px;line-height:1.7">Don't miss this opportunity. Your saved memory has the details you need.</p>
      <a href="${memoryUrl}" style="display:inline-block;padding:13px 20px;border-radius:10px;background:#6753d8;color:#fff;font-size:14px;font-weight:750;text-decoration:none">View My Memory</a>
      <p style="margin:26px 0 0;color:#9692a7;font-size:11px;line-height:1.6">You received this message because deadline email reminders are enabled in your TraceMind settings.</p>
    </div>
    <p style="margin:16px 0 0;text-align:center;color:#9692a7;font-size:11px">TraceMind · Your personal memory workspace</p>
  </div>
</body></html>`;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function reminderNotificationTitle(kind: string | null, automatic: boolean) {
  if (kind === "5_days") return "Upcoming reminder";
  if (kind === "24_hours") return "Reminder tomorrow";
  if (kind === "7_hours") return "Reminder approaching";
  if (kind === "1_hour") return "Reminder in one hour";
  if (kind === "at_deadline") return "Deadline reached";
  return automatic ? "Deadline approaching" : "Reminder";
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("CRON_SECRET is not configured.");
    return jsonResponse({ success: false, error: "Cron authentication is not configured." }, 500);
  }
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return jsonResponse({ success: false, error: "Unauthorized." }, 401);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const resendApiKey = process.env.RESEND_API_KEY;
  const reminderFromEmail = process.env.REMINDER_FROM_EMAIL;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const missingVariables = [
    !supabaseUrl && "NEXT_PUBLIC_SUPABASE_URL",
    !serviceRoleKey && "SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY",
    !resendApiKey && "RESEND_API_KEY",
    !reminderFromEmail && "REMINDER_FROM_EMAIL",
    !siteUrl && "NEXT_PUBLIC_SITE_URL",
  ].filter(Boolean);
  if (missingVariables.length) {
    console.error("Missing reminder configuration:", missingVariables);
    return jsonResponse({ success: false, error: "Missing required environment variables.", missing: missingVariables }, 500);
  }

  let siteOrigin: string;
  try {
    const configuredSiteUrl = new URL(siteUrl!);
    if (configuredSiteUrl.protocol !== "http:" && configuredSiteUrl.protocol !== "https:") {
      throw new Error("Site URL must use HTTP or HTTPS.");
    }
    siteOrigin = configuredSiteUrl.origin;
  } catch {
    console.error("NEXT_PUBLIC_SITE_URL must be an absolute HTTP or HTTPS URL.");
    return jsonResponse({ success: false, error: "NEXT_PUBLIC_SITE_URL is invalid." }, 500);
  }

  const supabase = createClient(supabaseUrl!, serviceRoleKey!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const startedAt = Date.now();
  const now = new Date();
  const nowIso = now.toISOString();
  const staleBefore = new Date(now.getTime() - CLAIM_TIMEOUT_MS).toISOString();
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  // Recover claims left behind by a timed-out function. The next conditional
  // claim below remains atomic, so two cron invocations cannot both own a row.
  const { error: staleError } = await supabase
    .from("reminders")
    .update({ notification_status: "pending", notification_claimed_at: null })
    .eq("completed", false)
    .eq("notification_status", "processing")
    .lt("notification_claimed_at", staleBefore);
  if (staleError) {
    console.error("Could not recover stale reminder claims:", staleError.message);
    return jsonResponse({ success: false, error: "Could not recover reminder claims." }, 500);
  }
  const { error: unclaimedStaleError } = await supabase
    .from("reminders")
    .update({ notification_status: "pending" })
    .eq("completed", false)
    .eq("notification_status", "processing")
    .is("notification_claimed_at", null);
  if (unclaimedStaleError) {
    console.error("Could not recover legacy reminder claims:", unclaimedStaleError.message);
    return jsonResponse({ success: false, error: "Could not recover legacy reminder claims." }, 500);
  }
  const { error: deliveryRecoveryError } = await supabase.from("notification_deliveries")
    .update({ status: "failed", last_error: "Recovered stale delivery claim; retrying with backoff.", updated_at: nowIso })
    .eq("status", "processing").lt("updated_at", staleBefore);
  if (deliveryRecoveryError) {
    console.error("Could not recover stale notification delivery claims:", deliveryRecoveryError.message);
    return jsonResponse({ success: false, error: "Could not recover notification delivery claims." }, 500);
  }

  const { data: remindersData, error: remindersError } = await supabase
    .from("reminders")
    .select("id,user_id,memory_id,title,reminder_at,deadline_at,reminder_kind,completed,notification_status")
    .eq("completed", false)
    .eq("notification_status", "pending")
    .lte("reminder_at", nowIso)
    .order("reminder_at", { ascending: true })
    .limit(100);
  if (remindersError) {
    console.error("Could not fetch due reminders:", remindersError.message);
    return jsonResponse({ success: false, error: "Could not fetch due reminders." }, 500);
  }

  const reminders = (remindersData ?? []) as Reminder[];
  for (const reminder of reminders) {
    const { data: claimed, error: claimError } = await supabase
      .from("reminders")
      .update({ notification_status: "processing", notification_claimed_at: nowIso, notification_error: null })
      .eq("id", reminder.id)
      .eq("completed", false)
      .eq("notification_status", "pending")
      .select("id")
      .maybeSingle();
    if (claimError) {
      console.error(`Could not claim reminder ${reminder.id}:`, claimError.message);
      failed++;
      continue;
    }
    if (!claimed) continue;

    try {
      const window = getReminderWindow(reminder.reminder_kind);
      let memory: Memory | null = null;
      if (reminder.memory_id) {
        const { data, error } = await supabase
          .from("memories")
          .select("id,user_id,title,category,deadline")
          .eq("id", reminder.memory_id)
          .eq("user_id", reminder.user_id)
          .maybeSingle();
        if (error) throw new Error(`Could not verify reminder memory: ${error.message}`);
        memory = (data as Memory | null) ?? null;
      }

      const isAutomaticDeadline = window !== null;
      if (isAutomaticDeadline && !isDeadlineReminderEligible({
        reminderAt: reminder.reminder_at,
        deadline: memory?.deadline ?? null,
        kind: reminder.reminder_kind,
        completed: reminder.completed,
      }, now)) {
        const { error } = await supabase.from("reminders")
          .update({ notification_status: "skipped", notification_claimed_at: null, notification_error: "Deadline is expired, removed, changed, or no longer eligible." })
          .eq("id", reminder.id).eq("notification_status", "processing");
        if (error) throw new Error(`Could not skip obsolete reminder: ${error.message}`);
        skipped++;
        continue;
      }
      if (reminder.memory_id && !memory) {
        const { error } = await supabase.from("reminders")
          .update({ notification_status: "skipped", notification_claimed_at: null, notification_error: "The linked memory no longer exists for this user." })
          .eq("id", reminder.id).eq("notification_status", "processing");
        if (error) throw new Error(`Could not skip orphaned reminder: ${error.message}`);
        skipped++;
        continue;
      }

      const { data: preferences, error: preferencesError } = await supabase
        .from("notification_preferences")
        .select("email_notifications,deadline_reminders,push_notifications,in_app_notifications,timezone,email_suppressed")
        .eq("user_id", reminder.user_id)
        .maybeSingle();
      if (preferencesError) throw new Error(`Could not read notification preferences: ${preferencesError.message}`);
      const preference = (preferences as NotificationPreferences | null) ?? null;
      let pushFailurePending = false;
      let emailFailurePending = false;

      const reminderTitle = memory?.title?.trim() || reminder.title?.trim() || "Your TraceMind reminder";
      const link = memory ? `/memories/${memory.id}` : "/reminders";
      const timeRemaining = memory?.deadline ? formatTimeRemaining(memory.deadline, now) : null;
      const intervalText = window?.label || "Scheduled reminder";
      const notificationMessage = memory?.deadline && timeRemaining
        ? reminder.reminder_kind === "at_deadline"
          ? `The deadline for ${reminderTitle} has been reached.`
          : `Your ${reminderTitle} deadline is approaching. About ${timeRemaining} remain.`
        : reminderTitle;
      const notificationTitle = reminderNotificationTitle(reminder.reminder_kind, isAutomaticDeadline);

      const remindersEnabled = preference?.deadline_reminders !== false;
      if (remindersEnabled && preference?.in_app_notifications !== false) {
        const { error: notificationError } = await supabase.from("notifications").upsert({
          user_id: reminder.user_id,
          reminder_id: reminder.id,
          type: "deadline",
          title: notificationTitle,
          message: notificationMessage,
          link,
          is_read: false,
        }, { onConflict: "reminder_id", ignoreDuplicates: true });
        if (notificationError) throw new Error(`Could not create in-app notification: ${notificationError.message}`);
        const { error: inAppLogError } = await supabase.from("notification_deliveries").upsert({
          reminder_id: reminder.id, channel: "in_app", status: "sent", idempotency_key: `reminder:${reminder.id}:in_app`, sent_at: nowIso, updated_at: nowIso,
        }, { onConflict: "reminder_id,channel", ignoreDuplicates: true });
        if (inAppLogError) throw new Error(`Could not record in-app delivery: ${inAppLogError.message}`);
      }

      if (remindersEnabled && preference?.push_notifications !== false) {
        const pushPayload = {
          title: notificationTitle,
          body: notificationMessage,
          url: link,
          tag: `reminder-${reminder.id}`,
        };
        const { error: deliveryInsertError } = await supabase.from("notification_deliveries").upsert({
          reminder_id: reminder.id, channel: "push", status: "pending", idempotency_key: `reminder:${reminder.id}:push`, updated_at: nowIso,
        }, { onConflict: "reminder_id,channel", ignoreDuplicates: true });
        if (deliveryInsertError) throw new Error(`Could not record push delivery: ${deliveryInsertError.message}`);
        const { data: priorDelivery, error: priorError } = await supabase.from("notification_deliveries").select("status,attempts,updated_at").eq("reminder_id", reminder.id).eq("channel", "push").maybeSingle();
        if (priorError) throw new Error(`Could not inspect push delivery: ${priorError.message}`);
        if (!TERMINAL_DELIVERY_STATUSES.has(priorDelivery?.status ?? "")) {
          const pushRetryAfter = new Date(now.getTime() - computeRetryDelayMs(priorDelivery?.attempts ?? 0)).toISOString();
          const { data: claim, error: claimError } = await supabase.from("notification_deliveries")
            .update({ status: "processing", attempts: (priorDelivery?.attempts ?? 0) + 1, updated_at: nowIso, last_error: null })
            .eq("reminder_id", reminder.id).eq("channel", "push").or(`status.eq.pending,and(status.eq.failed,attempts.lt.${MAX_DELIVERY_ATTEMPTS},updated_at.lt.${pushRetryAfter})`).select("id").maybeSingle();
          if (claimError) throw new Error(`Could not claim push delivery: ${claimError.message}`);
          if (claim) {
            try {
              const results = await sendPushToUser(reminder.user_id, pushPayload);
              const sentToDevice = results.some((result) => result.sent);
              if (!sentToDevice && results.some((result) => result.error)) throw new Error("Push service delivery failed.");
              const { error: markError } = await supabase.from("notification_deliveries").update({ status: sentToDevice ? "sent" : "skipped", last_error: sentToDevice ? null : "No active push subscription.", sent_at: sentToDevice ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", claim.id);
              if (markError) throw new Error(`Push delivered but status update failed: ${markError.message}`);
            } catch (pushError) {
              const message = errorMessage(pushError).slice(0, 1000);
              const exhausted = (priorDelivery?.attempts ?? 0) + 1 >= MAX_DELIVERY_ATTEMPTS;
              const permanent = isPermanentFailure("push", pushError) || exhausted;
              const { error: markError } = await supabase.from("notification_deliveries").update({ status: permanent ? "permanently_failed" : "failed", last_error: message, updated_at: new Date().toISOString() }).eq("id", claim.id);
              if (markError) console.error("Could not record push failure:", markError.message);
              console.error(`Push delivery failed for reminder ${reminder.id}:`, message);
              pushFailurePending = !permanent;
            }
          } else pushFailurePending = !TERMINAL_DELIVERY_STATUSES.has(priorDelivery?.status ?? "");
        }
      }

      if (!shouldSendDeadlineEmail(preference) || preference?.email_suppressed === true) {
        const reason = preference?.email_suppressed === true
          ? "Email suppressed after a bounce or complaint."
          : null;
        const { error: logError } = await supabase.from("notification_deliveries").upsert({
          reminder_id: reminder.id, channel: "email", status: "skipped", idempotency_key: `reminder:${reminder.id}:email`, last_error: reason, updated_at: nowIso,
        }, { onConflict: "reminder_id,channel", ignoreDuplicates: true });
        if (logError) throw new Error(`Could not record email preference: ${logError.message}`);
        const { error } = await supabase.from("reminders")
          .update({ notification_status: pushFailurePending ? "pending" : "skipped", notification_claimed_at: null, notification_error: pushFailurePending ? "Push delivery will retry with backoff." : null })
          .eq("id", reminder.id).eq("notification_status", "processing");
        if (error) throw new Error(`Could not mark email-disabled reminder: ${error.message}`);
        skipped++;
        continue;
      }

      const { data: authData, error: userError } = await supabase.auth.admin.getUserById(reminder.user_id);
      if (userError) throw new Error(`Could not retrieve reminder owner: ${userError.message}`);
      const recipient = authData.user?.email;
      if (!recipient) throw new Error("The reminder owner has no email address.");

      const memoryUrl = new URL(link, siteOrigin).toString();
      const html = memory?.deadline && timeRemaining && window
        ? emailHtml({
            title: reminderTitle,
            category: memory.category || "Other",
            deadline: formatDeadline(memory.deadline, preference?.timezone),
            timeRemaining,
            reminderLabel: intervalText,
            memoryUrl,
          })
        : emailHtml({
            title: reminderTitle,
            category: "Reminder",
            deadline: formatDeadline(reminder.reminder_at, preference?.timezone),
            timeRemaining: "Now",
            reminderLabel: intervalText,
            memoryUrl,
          });

      const { error: emailLogError } = await supabase.from("notification_deliveries").upsert({
        reminder_id: reminder.id, channel: "email", status: "pending", idempotency_key: `reminder:${reminder.id}:email`, updated_at: nowIso,
      }, { onConflict: "reminder_id,channel", ignoreDuplicates: true });
      if (emailLogError) throw new Error(`Could not record email delivery: ${emailLogError.message}`);
      const { data: emailPrior, error: emailPriorError } = await supabase.from("notification_deliveries").select("id,status,attempts,updated_at")
        .eq("reminder_id", reminder.id).eq("channel", "email").maybeSingle();
      if (emailPriorError) throw new Error(`Could not inspect email delivery: ${emailPriorError.message}`);
      if (!TERMINAL_DELIVERY_STATUSES.has(emailPrior?.status ?? "")) {
        const emailRetryAfter = new Date(now.getTime() - computeRetryDelayMs(emailPrior?.attempts ?? 0)).toISOString();
        const { data: emailClaim, error: emailClaimError } = await supabase.from("notification_deliveries")
          .update({ status: "processing", attempts: (emailPrior?.attempts ?? 0) + 1, updated_at: nowIso, last_error: null })
          .eq("id", emailPrior?.id).or(`status.eq.pending,and(status.eq.failed,attempts.lt.${MAX_DELIVERY_ATTEMPTS},updated_at.lt.${emailRetryAfter})`).select("id").maybeSingle();
        if (emailClaimError) throw new Error(`Could not claim email delivery: ${emailClaimError.message}`);
        if (emailClaim) {
          try {
            const sentEmail = await sendIdempotentReminderEmail({ apiKey: resendApiKey!, from: reminderFromEmail!, to: recipient, reminderId: reminder.id, title: reminderTitle, html });
            const providerMessageId = (sentEmail as { id?: string } | null)?.id ?? null;
            const { error: emailMarkError } = await supabase.from("notification_deliveries").update({ status: "sent", provider_message_id: providerMessageId, sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", emailClaim.id);
            if (emailMarkError) throw new Error(`Email delivered but delivery log update failed: ${emailMarkError.message}`);
          } catch (emailError) {
            const message = errorMessage(emailError).slice(0, 1000);
            const exhausted = (emailPrior?.attempts ?? 0) + 1 >= MAX_DELIVERY_ATTEMPTS;
            const permanent = isPermanentFailure("email", emailError) || exhausted;
            await supabase.from("notification_deliveries").update({ status: permanent ? "permanently_failed" : "failed", last_error: message, updated_at: new Date().toISOString() }).eq("id", emailClaim.id);
            if (permanent) {
              emailFailurePending = false;
            } else {
              emailFailurePending = true;
              throw emailError;
            }
          }
        } else emailFailurePending = !TERMINAL_DELIVERY_STATUSES.has(emailPrior?.status ?? "");
      }

      const { error: sentError } = await supabase.from("reminders")
        .update({ notification_status: pushFailurePending || emailFailurePending ? "pending" : "sent", notification_sent_at: new Date().toISOString(), notification_claimed_at: null, notification_error: pushFailurePending || emailFailurePending ? "A channel delivery will retry with backoff." : null })
        .eq("id", reminder.id).eq("notification_status", "processing");
      if (sentError) throw new Error(`Email delivered, but reminder status could not be saved: ${sentError.message}`);
      sent++;
      console.info(`Deadline reminder sent: reminder=${reminder.id} user=${reminder.user_id} memory=${reminder.memory_id ?? "none"}`);
    } catch (error) {
      const message = errorMessage(error).slice(0, 1000);
      console.error(`Reminder ${reminder.id} failed:`, message);
      const { error: resetError } = await supabase.from("reminders")
        .update({ notification_status: "pending", notification_claimed_at: null, notification_error: message })
        .eq("id", reminder.id).eq("notification_status", "processing");
      if (resetError) console.error(`Could not reset reminder ${reminder.id}:`, resetError.message);
      failed++;
    }
  }

  const result = { success: failed === 0, checked: reminders.length, sent, skipped, failed, checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt };
  console.info("TraceMind reminder cron completed:", result);
  return jsonResponse(result);
}
