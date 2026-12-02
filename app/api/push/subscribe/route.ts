import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";
import { normalizePushSubscription } from "../../../../lib/push/config.js";

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  let value: any;
  try { value = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  let row;
  try { row = normalizePushSubscription(value, user.id); }
  catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid push subscription." }, { status: 400 }); }
  const { error: insertError } = await supabase.from("push_subscriptions").upsert(row, { onConflict: "endpoint", ignoreDuplicates: true });
  if (insertError) { console.error("Push subscription save failed", insertError); return NextResponse.json({ error: "Could not save push subscription." }, { status: 500 }); }
  const { data: owned, error: lookupError } = await supabase.from("push_subscriptions").select("id,user_id").eq("endpoint", row.endpoint).maybeSingle();
  if (lookupError) { console.error("Push subscription lookup failed", lookupError); return NextResponse.json({ error: "Could not verify push subscription." }, { status: 500 }); }
  if (!owned || owned.user_id !== user.id) return NextResponse.json({ error: "This browser subscription is already associated with another account." }, { status: 409 });
  const { error } = await supabase.from("push_subscriptions").update({ p256dh: row.p256dh, auth: row.auth, expiration_time: row.expiration_time, updated_at: row.updated_at }).eq("id", owned.id).eq("user_id", user.id);
  if (error) { console.error("Push subscription save failed", error); return NextResponse.json({ error: "Could not save push subscription." }, { status: 500 }); }
  return NextResponse.json({ success: true });
}
