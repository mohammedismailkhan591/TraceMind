"use strict";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function safePath(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "/";
  let url;
  try {
    url = new URL(rawUrl, self.location.origin);
  } catch {
    return "/";
  }
  if (url.origin === self.location.origin) {
    return url.pathname + url.search + url.hash;
  }
  return "/";
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = typeof payload.title === "string" && payload.title.trim()
    ? payload.title
    : "TraceMind reminder";
  const body = typeof payload.body === "string" ? payload.body : "";
  const target = safePath(payload.url);
  const tag = typeof payload.tag === "string" && payload.tag.trim()
    ? payload.tag
    : "tracemind-reminder";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      data: { url: target },
      badge: "/tracemind-ai-head.webp",
      icon: "/tracemind-ai-head.webp",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const target = safePath(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(target);
      }
      return null;
    })
  );
});