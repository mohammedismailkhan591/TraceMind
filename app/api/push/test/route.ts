import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";
import { sendPushToUser } from "../../../../lib/push/server";

export async function POST() {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") return NextResponse.json({ error: "Push testing is available only in development." }, { status: 404 });
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const result = await sendPushToUser(user.id, { title: "TraceMind test notification", body: "Push notifications are set up on this device.", url: "/settings", tag: `test-${Date.now()}` });
    if (!result.some((item) => item.sent)) {
      if (result.some((item) => item.error)) return NextResponse.json({ error: result.find((item) => item.error)?.error || "Push service unavailable." }, { status: 503 });
      if (result.some((item) => item.expired)) return NextResponse.json({ error: "Push subscription expired. Enable push again on this device." }, { status: 410 });
      return NextResponse.json({ error: "No active push subscription is registered on this device." }, { status: 409 });
    }
    return NextResponse.json({ success: true });
  } catch (err) { console.error("Push test failed", err); return NextResponse.json({ error: err instanceof Error ? err.message : "Push service unavailable." }, { status: 503 }); }
}
