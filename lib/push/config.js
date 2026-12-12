export function getVapidConfig(env = process.env) {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const subject = env.VAPID_SUBJECT;
  const missing = [!publicKey && "NEXT_PUBLIC_VAPID_PUBLIC_KEY", !privateKey && "VAPID_PRIVATE_KEY", !subject && "VAPID_SUBJECT"].filter(Boolean);
  if (missing.length) throw new Error(`Web Push configuration is missing: ${missing.join(", ")}.`);
  if (!/^[A-Za-z0-9_-]{80,90}$/.test(publicKey)) throw new Error("NEXT_PUBLIC_VAPID_PUBLIC_KEY is not a valid base64url VAPID public key.");
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)) throw new Error("VAPID_PRIVATE_KEY is not a valid base64url VAPID private key.");
  if (!(subject.startsWith("mailto:") || /^https:\/\//i.test(subject))) throw new Error("VAPID_SUBJECT must be a mailto: address or HTTPS URL.");
  return { publicKey, privateKey, subject };
}

// Client-safe accessor: browsers only ever see the public key. Server-only
// values (private key, subject) are undefined in the browser bundle, so the
// full getVapidConfig() validator must never run client-side. Returns null
// when push is not configured instead of throwing.
export function getVapidPublicKey(env = process.env) {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey || !/^[A-Za-z0-9_-]{80,90}$/.test(publicKey)) return null;
  return publicKey;
}

export function normalizePushSubscription(value, userId, now = new Date()) {
  if (!value || typeof value.endpoint !== "string" || typeof value.keys?.p256dh !== "string" || typeof value.keys?.auth !== "string") throw new Error("A valid Push API subscription is required.");
  let endpoint;
  try { endpoint = new URL(value.endpoint); } catch { throw new Error("Invalid push endpoint."); }
  if (endpoint.protocol !== "https:") throw new Error("Invalid push endpoint.");
  if (value.expirationTime != null && (!Number.isFinite(value.expirationTime) || value.expirationTime <= 0)) throw new Error("Invalid subscription expiration time.");
  return {
    user_id: userId,
    endpoint: endpoint.href,
    p256dh: value.keys.p256dh,
    auth: value.keys.auth,
    expiration_time: value.expirationTime ? new Date(value.expirationTime).toISOString() : null,
    updated_at: now.toISOString(),
  };
}
