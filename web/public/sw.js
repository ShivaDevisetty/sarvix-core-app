// Sarvix service worker.
// 1. Web push: pushes carry no payload (docs/adr/0012), so on each push this
//    fetches the newest unread notifications with the signed-in session.
// 2. Offline pages (docs/adr/0006), only when registered as /sw.js?offline=1
//    (production builds): the app's pages are fetched network-first and the
//    last copy is kept for offline use; build files are kept cache-first.
//    API data is not cached here: the page keeps it, encrypted, in IndexedDB.
//    Sign-out deletes the page cache.
const shown = new Set();
const OFFLINE = new URL(self.location.href).searchParams.get("offline") === "1";
const PAGES = "sarvix-pages-v1";
const STATIC = "sarvix-static-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("sarvix-") && name !== PAGES && name !== STATIC) await caches.delete(name);
        if (!OFFLINE && name.startsWith("sarvix-")) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);

const OFFLINE_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · Sarvix Core</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5">
<h1>You're offline</h1><p>This page hasn't been opened in this browser yet, so there is no saved copy. Pages you have opened before still work offline:</p>
<p><a href="/home">Home</a> · <a href="/notes">Notes</a> · <a href="/todo">To-Do</a> · <a href="/calendar">Calendar</a> · <a href="/settings/sync">Sync and offline</a></p></body></html>`;

/** Cache key for a page or its React Server Component payload. */
function pageKey(request) {
  const url = new URL(request.url);
  url.searchParams.delete("_rsc");
  if (request.headers.get("RSC") === "1") url.searchParams.set("__rsc", "1");
  return url.href;
}

async function networkFirst(request) {
  const cache = await caches.open(PAGES);
  const key = pageKey(request);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic" && !response.redirected) await cache.put(key, response.clone());
    return response;
  } catch {
    const saved = await cache.match(key);
    if (saved) return saved;
    if (request.mode === "navigate") return new Response(OFFLINE_PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    return Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  if (!OFFLINE) return;
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) return event.respondWith(cacheFirst(request));
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth") || url.pathname.startsWith("/_next/")) return;
  if (request.mode === "navigate" || request.headers.get("RSC") === "1") event.respondWith(networkFirst(request));
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let items = [];
      try {
        const res = await fetch("/api/v1/notifications?unread=true&limit=5", { credentials: "same-origin" });
        if (res.ok) items = (await res.json()).notifications;
      } catch {
        // offline: fall through to the generic notice
      }
      const fresh = items.filter((n) => !shown.has(n.id)).slice(0, 3);
      if (fresh.length === 0) {
        // Browsers require a visible notification for every push.
        await self.registration.showNotification("Sarvix Core", { body: "You have a new reminder.", tag: "sarvix-generic", data: { link: "/notifications" } });
        return;
      }
      for (const n of fresh) {
        shown.add(n.id);
        await self.registration.showNotification(n.title, { body: n.body, tag: n.id, data: { link: n.link || "/notifications", id: n.id } });
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link || "/notifications", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        return open.navigate(target);
      }
      return self.clients.openWindow(target);
    })(),
  );
});
