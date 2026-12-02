import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";
import { createServiceSupabase, sendPushToUser } from "../../../../lib/push/server";
import { getReminderWindow } from "../../../../lib/deadline-reminders.js";
import { buildNotificationTestContent, NOTIFICATION_TEST_CHANNELS, NOTIFICATION_TEST_KINDS, selectNotificationTestChannels } from "../../../../lib/notification-test.js";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ error: "Notification testing is available only in development." }, { status: 404 });
  }
  const authClient = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await authClient.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  let input: { kind?: string; channel?: string };
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (!NOTIFICATION_TEST_KINDS.includes(input.kind as string) || !NOTIFICATION_TEST_CHANNELS.includes(input.channel as string)) {
    return NextResponse.json({ error: "Choose a valid reminder type and channel." }, { status: 400 });
  }

  try {
    const db = createServiceSupabase();
    const [{ data: prefs }, { data: authUser }] = await Promise.all([
      db.from("notification_preferences").select("email_notifications,deadline_reminders,push_notifications,in_app_notifications").eq("user_id", user.id).maybeSingle(),
      authClient.auth.getUser(),
    ]);
    const enabled = {
      in_app: prefs?.deadline_reminders !== false && prefs?.in_app_notifications !== false,
      push: prefs?.deadline_reminders !== false && prefs?.push_notifications !== false,
      email: prefs?.deadline_reminders !== false && prefs?.email_notifications !== false,
    };
    const targets = selectNotificationTestChannels(input.channel!, enabled) as Array<keyof typeof enabled>;
    const window = getReminderWindow(input.kind);
    const id = crypto.randomUUID();
    const content = buildNotificationTestContent(input.kind!, window!.label, id);
    const { title, message } = content;
    const results: Record<string, { status: string; error?: string }> = {};

    for (const channel of targets) {
      if (channel === "in_app") {
        const { error } = await db.from("notifications").insert({ user_id: user.id, type: "deadline", title, message, link: "/settings", is_read: false });
        results[channel] = error ? { status: "failed", error: error.message } : { status: "sent" };
      } else if (channel === "push") {
        try {
          const deliveries = await sendPushToUser(user.id, { title, body: message, url: "/settings", tag: content.pushTag });
          const success = deliveries.some((delivery) => delivery.sent);
          results[channel] = success ? { status: "sent" } : { status: "failed", error: deliveries.some((d) => d.expired) ? "Push subscription expired. Re-enable push in Settings." : deliveries.find((d) => d.error)?.error || "No active push subscription is registered for this account." };
        } catch (error) { results[channel] = { status: "failed", error: error instanceof Error ? error.message : String(error) }; }
      } else {
        const apiKey = process.env.RESEND_API_KEY;
        const from = process.env.REMINDER_FROM_EMAIL;
        const to = authUser.user?.email;
        if (!apiKey || !from || !to) { results[channel] = { status: "failed", error: "Email test requires RESEND_API_KEY, REMINDER_FROM_EMAIL, and an account email." }; continue; }
        try {
          const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": content.emailIdempotencyKey }, body: JSON.stringify({ from, to: [to], subject: title, html: `<p>${message}</p><p>This development-only test does not create a production reminder.</p>` }), signal: AbortSignal.timeout(15000) });
          const body = await response.json().catch(() => ({}));
          results[channel] = response.ok ? { status: "sent" } : { status: "failed", error: typeof body.message === "string" ? body.message : `Email provider returned HTTP ${response.status}.` };
        } catch (error) { results[channel] = { status: "failed", error: error instanceof Error ? error.message : String(error) }; }
      }
    }
    for (const channel of Object.keys(enabled) as Array<keyof typeof enabled>) if (!targets.includes(channel)) results[channel] = { status: "skipped", error: "Disabled in your notification settings." };
    return NextResponse.json({ kind: input.kind, results });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Notification test failed." }, { status: 500 });
  }
}
