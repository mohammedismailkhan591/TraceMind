export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function subscribeToPush(publicKey: string) {
  if (!pushSupported()) throw new Error("This browser does not support Web Push.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "Notification permission is denied in browser settings." : "Notification permission was not granted.");
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  let existing = await registration.pushManager.getSubscription();
  if (existing?.expirationTime && existing.expirationTime <= Date.now()) {
    await existing.unsubscribe();
    existing = null;
  }
  const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
  const response = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Could not save this browser subscription.");
  return subscription;
}

export async function unsubscribeFromPush() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const response = await fetch("/api/push/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
  if (!response.ok) throw new Error("Could not remove the saved push subscription.");
  await subscription.unsubscribe();
}

export async function checkAndRecoverPushSubscription(publicKey: string): Promise<{ subscribed: boolean; error?: string }> {
  if (!pushSupported()) return { subscribed: false, error: "Push not supported" };
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return { subscribed: false, error: "Permission not granted" };
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const existing = await registration?.pushManager.getSubscription();
    if (existing && (!existing.expirationTime || existing.expirationTime > Date.now())) {
      const response = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(existing.toJSON()) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not synchronize push subscription with server.");
      return { subscribed: true };
    }
    await subscribeToPush(publicKey);
    return { subscribed: true };
  } catch (err) {
    return { subscribed: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function decodeKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}
