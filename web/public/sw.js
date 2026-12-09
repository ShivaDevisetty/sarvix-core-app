// Sarvix service worker: shows web push notifications.
// Pushes carry no payload (docs/adr/0012), so on each push this fetches the
// newest unread notifications with the signed-in session and shows them.
const shown = new Set();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
