"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Field, Input } from "@/components/ui";
import type { AppNotification } from "@/contract/notifications";
import { api, messageOf, SERVICE_WORKER_URL } from "@/lib/api-client";
import { type DisplayPrefs, formatInstant } from "@/lib/format";
import { addDays, todayIn, zonedToUtc } from "@/lib/time";

const announce = () => window.dispatchEvent(new Event("sarvix:notifications"));

export function NotificationsApp({
  prefs,
  settings,
}: {
  prefs: DisplayPrefs;
  settings: { pushEnabled: boolean; quietHoursStart: string | null; quietHoursEnd: string | null };
}) {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    try {
      const body = await api<{ notifications: AppNotification[] }>(`/api/v1/notifications?limit=100${unreadOnly ? "&unread=true" : ""}`);
      setItems(body.notifications);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [unreadOnly]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const run = async (fn: () => Promise<unknown>, message?: string) => {
    try {
      await fn();
      if (message) setNotice(message);
      await load();
      announce();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const open = async (n: AppNotification) => {
    if (!n.read) await api(`/api/v1/notifications/${n.id}`, { method: "PATCH", body: { read: true } }).catch(() => undefined);
    announce();
    if (n.link) router.push(n.link);
    else void load();
  };

  const snoozeUntilTomorrow = () => {
    const at = zonedToUtc(addDays(todayIn(prefs.timeZone), 1), "09:00", prefs.timeZone);
    return Math.max(5, Math.round((at.getTime() - Date.now()) / 60_000));
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Notifications</h1>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} className="size-4" /> Unread only
        </label>
        <Button variant="secondary" onClick={() => run(() => api("/api/v1/notifications/read-all", { method: "POST" }))}>
          Mark all read
        </Button>
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {!items ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState>No notifications. Reminders you set on notes, tasks and events appear here.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-border card">
          {items.map((n) => (
            <li key={n.id} className={`flex flex-wrap items-start gap-3 p-3 ${n.read ? "" : "bg-primary/5"}`}>
              <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary"}`} />
              <button onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                <span className={`block truncate ${n.read ? "" : "font-semibold"}`}>
                  {n.title}
                  {!n.read && <span className="sr-only"> (unread)</span>}
                </span>
                {n.body && <span className="block truncate text-sm text-muted">{n.body}</span>}
                <span className="text-xs text-muted">{formatInstant(n.createdAt, prefs)}</span>
              </button>
              <div className="flex flex-wrap gap-1">
                {n.canSnooze && (
                  <>
                    <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => run(() => api(`/api/v1/notifications/${n.id}/snooze`, { method: "POST", body: { minutes: 10 } }), "Snoozed for 10 minutes.")}>
                      10 min
                    </Button>
                    <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => run(() => api(`/api/v1/notifications/${n.id}/snooze`, { method: "POST", body: { minutes: 60 } }), "Snoozed for an hour.")}>
                      1 hour
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-8 px-2 text-xs"
                      onClick={() => run(() => api(`/api/v1/notifications/${n.id}/snooze`, { method: "POST", body: { minutes: snoozeUntilTomorrow() } }), "Snoozed until tomorrow 9:00.")}
                    >
                      Tomorrow
                    </Button>
                  </>
                )}
                <Button variant="ghost" className="min-h-8 px-2 text-xs" onClick={() => run(() => api(`/api/v1/notifications/${n.id}`, { method: "PATCH", body: { read: !n.read } }))}>
                  {n.read ? "Mark unread" : "Mark read"}
                </Button>
                <Button variant="ghost" className="min-h-8 px-2 text-xs" aria-label={`Dismiss ${n.title}`} onClick={() => run(() => api(`/api/v1/notifications/${n.id}`, { method: "DELETE" }))}>
                  ✕
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <PushSettings initial={settings} />
      <p className="text-sm text-muted">
        Set reminders on <Link href="/notes" className="font-medium text-primary hover:underline">notes</Link>, <Link href="/todo" className="font-medium text-primary hover:underline">tasks</Link> and{" "}
        <Link href="/calendar" className="font-medium text-primary hover:underline">events</Link>.
      </p>
    </div>
  );
}

function keyBytes(base64url: string) {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((base64url.length + 3) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function PushSettings({ initial }: { initial: { pushEnabled: boolean; quietHoursStart: string | null; quietHoursEnd: string | null } }) {
  const [prefs, setPrefs] = useState(initial);
  const [device, setDevice] = useState<"unsupported" | "unconfigured" | "off" | "on" | "blocked" | "checking">("checking");
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string }>();

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setDevice("unsupported");
      const config = await api<{ webPushPublicKey: string | null }>("/api/v1/push/config").catch(() => ({ webPushPublicKey: null }));
      if (!config.webPushPublicKey) return setDevice("unconfigured");
      if (Notification.permission === "denied") return setDevice("blocked");
      const registration = await navigator.serviceWorker.getRegistration("/");
      const sub = await registration?.pushManager.getSubscription();
      setDevice(sub ? "on" : "off");
    })();
  }, []);

  const enable = async () => {
    try {
      const config = await api<{ webPushPublicKey: string | null }>("/api/v1/push/config");
      if (!config.webPushPublicKey) return setDevice("unconfigured");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setDevice(permission === "denied" ? "blocked" : "off");
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.webPushPublicKey) });
      await api("/api/v1/push/subscriptions", { method: "POST", body: { kind: "web", endpoint: sub.endpoint } });
      setDevice("on");
      setMessage({ tone: "success", text: "This browser will show reminders." });
    } catch (e) {
      setMessage({ tone: "error", text: messageOf(e) });
    }
  };

  const disable = async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    if (sub) {
      await api("/api/v1/push/subscriptions", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => undefined);
      await sub.unsubscribe();
    }
    setDevice("off");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const start = prefs.quietHoursStart || null;
      const end = prefs.quietHoursEnd || null;
      if (Boolean(start) !== Boolean(end)) throw new Error("Set both a start and an end for quiet hours, or neither.");
      await api("/api/v1/me/settings", { method: "PATCH", body: { pushEnabled: prefs.pushEnabled, quietHoursStart: start, quietHoursEnd: end } });
      setMessage({ tone: "success", text: "Notification settings saved." });
    } catch (err) {
      setMessage({ tone: "error", text: messageOf(err) });
    }
  };

  return (
    <Card title="Notification settings" description="Reminders always appear here. Push also alerts you when Sarvix is closed.">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">This browser:</span>
        {device === "checking" && <span className="text-muted">Checking…</span>}
        {device === "unsupported" && <span className="text-muted">Push is not supported in this browser.</span>}
        {device === "unconfigured" && <span className="text-muted">Push is not set up on this server yet.</span>}
        {device === "blocked" && <span className="text-muted">Notifications are blocked in the browser&apos;s site settings.</span>}
        {device === "off" && <Button variant="secondary" onClick={enable}>Turn on push for this browser</Button>}
        {device === "on" && (
          <>
            <span>Push is on.</span>
            <Button variant="ghost" onClick={disable}>
              Turn off
            </Button>
          </>
        )}
      </div>
      <form onSubmit={save} className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={prefs.pushEnabled} onChange={(e) => setPrefs({ ...prefs, pushEnabled: e.target.checked })} />
          Send push notifications to my devices
        </label>
        <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
          <Field label="Quiet from">
            <Input type="time" value={prefs.quietHoursStart ?? ""} onChange={(e) => setPrefs({ ...prefs, quietHoursStart: e.target.value || null })} />
          </Field>
          <Field label="Until">
            <Input type="time" value={prefs.quietHoursEnd ?? ""} onChange={(e) => setPrefs({ ...prefs, quietHoursEnd: e.target.value || null })} />
          </Field>
        </div>
        <p className="text-xs text-muted">During quiet hours reminders still arrive here, without a push alert.</p>
        <Button type="submit" className="self-start">
          Save
        </Button>
      </form>
    </Card>
  );
}
