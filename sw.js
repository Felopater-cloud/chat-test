// Service worker: offline support + notifications.
// Notifications never show who wrote or what they wrote — only that something arrived.
const CACHE = "chat-test-v3";
const SHELL = [
  "./", "./index.html", "./style.css", "./app.js", "./app-config.js", "./firebase-config.js",
  "./crypto.js", "./idb.js", "./media.js", "./streak.js", "./stickers.js", "./call.js", "./icons.js",
  "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
  );
});

self.addEventListener("push", (e) => {
  let kind = "m";
  try { kind = (e.data && e.data.json().k) || "m"; } catch {}
  const call = kind === "c";
  e.waitUntil((async () => {
    // Don't buzz if the chat is already open on screen
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const visible = wins.some((w) => w.visibilityState === "visible" && w.focused);
    // iPhone requires a notification for every push; elsewhere skip it if the chat is open
    const apple = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent);
    if (visible && !call && !apple) return;
    await self.registration.showNotification("Chat Test", {
      body: call ? "📞 Incoming audio call" : "New message",
      tag: call ? "chat-test-call" : "chat-test",
      renotify: true,
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      requireInteraction: call,
      vibrate: call ? [400, 200, 400, 200, 400] : [120],
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if ("focus" in w) return w.focus(); }
    return self.clients.openWindow("./");
  })());
});
