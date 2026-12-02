import "server-only";
import webpush from "web-push";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getVapidConfig } from "./config.js";

let configured = false;
export function configureWebPush() {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!configured) { webpush.setVapidDetails(subject, publicKey, privateKey); configured = true; }
}

export function createServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function sendPushToUser(userId: string, payload: { title: string; body: string; url: string; tag: string }) {
  configureWebPush();
  const db = createServiceSupabase();
  const { data, error } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId);
  if (error) throw error;
  const results = await Promise.all((data ?? []).map(async (row) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(payload), { TTL: 60 * 60 });
      await db.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", row.id).eq("user_id", userId);
      return { sent: true };
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await db.from("push_subscriptions").delete().eq("id", row.id).eq("user_id", userId);
        if (deleteError) console.error("Could not remove expired push subscription", deleteError);
        return { sent: false, expired: true };
      }
      console.error("Push delivery failed", err);
      return { sent: false, error: err instanceof Error ? err.message : String(err) };
    }
  }));
  return results;
}
