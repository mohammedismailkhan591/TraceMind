import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  let endpoint: unknown;
  try { endpoint = (await request.json()).endpoint; } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  if (typeof endpoint !== "string") return NextResponse.json({ error: "Subscription endpoint is required." }, { status: 400 });
  const { error } = await supabase.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", endpoint);
  if (error) { console.error("Push subscription removal failed", error); return NextResponse.json({ error: "Could not remove push subscription." }, { status: 500 }); }
  return NextResponse.json({ success: true });
}
