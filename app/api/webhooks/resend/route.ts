import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Resend signs webhooks with Svix. The signing secret is base64 (whsec_...).
function verifySvixSignature(secret: string, header: string | null, id: string | null, timestamp: string | null, payload: string): boolean {
  if (!header || !id || !timestamp || !secret) return false;
  const rawSecret = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(rawSecret, "base64");
  } catch {
    return false;
  }
  const signed = `${id}.${timestamp}.${payload}`;
  const expected = createHmac("sha256", key).update(signed).digest();
  const provided = header
    .split(/[\s,]+/)
    .filter((part) => part.startsWith("v1,"))
    .map((part) => part.slice(3));
  for (const signature of provided) {
    let sigBuf: Buffer;
    try {
      sigBuf = Buffer.from(signature, "base64");
    } catch {
      continue;
    }
    if (sigBuf.length === expected.length && timingSafeEqual(sigBuf, expected)) return true;
  }
  return false;
}

type ResendEvent = {
  type?: string;
  created_at?: string;
  data?: { email_id?: string; from?: string; to?: string[]; subject?: string };
};

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }

  const payload = await request.text();
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signature = request.headers.get("svix-signature");
  if (!verifySvixSignature(secret, signature, id, timestamp, payload)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  // Reject stale deliveries (older than 5 minutes) to block replay attacks.
  if (timestamp) {
    const sentAt = Number(timestamp);
    if (Number.isFinite(sentAt) && Math.abs(Date.now() / 1000 - sentAt) > 300) {
      return NextResponse.json({ error: "Stale webhook." }, { status: 400 });
    }
  }

  let event: ResendEvent;
  try {
    event = JSON.parse(payload) as ResendEvent;
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const emailId = event.data?.email_id;
  const type = event.type ?? "";
  const statusMap: Record<string, string> = {
    "email.delivered": "delivered",
    "email.bounced": "bounced",
    "email.complained": "complained",
  };
  const nextStatus = statusMap[type];
  if (!nextStatus || !emailId) {
    // Acknowledged but nothing to record (e.g. email.sent/opened/clicked).
    return NextResponse.json({ received: true, ignored: true });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Server configuration is missing." }, { status: 500 });
  }
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: delivery, error: lookupError } = await db
    .from("notification_deliveries")
    .select("id, reminder_id, status")
    .eq("provider_message_id", emailId)
    .maybeSingle();
  if (lookupError) {
    console.error("Resend webhook lookup failed:", lookupError.message);
    return NextResponse.json({ error: "Could not record delivery." }, { status: 500 });
  }
  if (!delivery) {
    return NextResponse.json({ received: true, unmatched: true });
  }

  const { error: updateError } = await db
    .from("notification_deliveries")
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq("id", delivery.id)
    .neq("status", "delivered");
  if (updateError) {
    console.error("Resend webhook update failed:", updateError.message);
    return NextResponse.json({ error: "Could not record delivery." }, { status: 500 });
  }

  // Suppress further email to this user after a hard bounce or complaint.
  if (nextStatus === "bounced" || nextStatus === "complained") {
    const { data: reminder } = await db.from("reminders").select("user_id").eq("id", delivery.reminder_id).maybeSingle();
    if (reminder?.user_id) {
      const { error: suppressError } = await db
        .from("notification_preferences")
        .update({ email_suppressed: true, updated_at: new Date().toISOString() })
        .eq("user_id", reminder.user_id);
      if (suppressError) console.error("Could not set email suppression:", suppressError.message);
    }
  }

  return NextResponse.json({ received: true });
}