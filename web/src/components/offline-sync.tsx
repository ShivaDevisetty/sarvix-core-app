"use client";

import Link from "next/link";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { offlineEngine, SERVICE_WORKER_URL, send, syncNow } from "@/lib/api-client";
import type { OfflineStatus } from "@/lib/offline/engine";

/** GET paths saved ahead of time, so the main screens open offline without a visit first. */
export function prewarmPaths(today = new Date()) {
  const month = (offset: number) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1));
    return d.toISOString().slice(0, 10);
  };
  return [
    "/api/v1/home",
    "/api/v1/notes?view=active",
    ...["myday", "today", "upcoming", "inbox", "all"].map((v) => `/api/v1/tasks?view=${v}`),
    "/api/v1/calendars",
    `/api/v1/events?from=${month(-1)}&to=${month(3)}`,
    "/api/v1/notifications?limit=100",
    "/api/v1/ids",
    "/api/v1/fitness/overview",
    "/api/v1/fitness/profile",
    "/api/v1/journey/overview",
    "/api/v1/travel/overview",
    "/api/v1/travel/trips",
    "/api/v1/cashflow/overview",
    "/api/v1/cashflow/profile",
    "/api/v1/cashflow/accounts",
    "/api/v1/cashflow/categories",
    `/api/v1/cashflow/transactions?from=${month(0)}`,
    "/api/v1/cashflow/budgets",
    "/api/v1/cashflow/bills",
    "/api/v1/cashflow/debts",
    "/api/v1/wealth/overview",
  ];
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

const noop = () => () => undefined;

/** Live offline status from the browser's offline store. */
export function useOfflineStatus(): OfflineStatus | null {
  const engine = typeof window === "undefined" ? null : offlineEngine();
  useEffect(() => void engine?.publish(), [engine]);
  const subscribe = useCallback((fn: () => void) => (engine ? engine.subscribe(fn) : noop()), [engine]);
  return useSyncExternalStore(
    subscribe,
    () => engine?.status ?? null,
    () => null,
  );
}

/**
 * Keeps the browser's offline copy current: sends waiting changes and
 * refreshes saved data on load, on reconnect, when the tab comes back and
 * every 5 minutes; saves the main screens every 6 hours. Also registers the
 * service worker that keeps the app's pages for offline use.
 */
export function OfflineSync() {
  const status = useOfflineStatus();

  useEffect(() => {
    const engine = offlineEngine();
    if (!engine) return;
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: "/" }).catch(() => undefined);
    }
    let alive = true;
    const run = async () => {
      if (!alive || !navigator.onLine) return;
      const report = await syncNow().catch(() => null);
      if (!alive || !report || report.offline || report.signedOut) return;
      const last = await engine.prewarmedAt();
      if (!last || Date.now() - Date.parse(last) > SIX_HOURS) await engine.prewarm(send, prewarmPaths());
    };
    const onVisible = () => document.visibilityState === "visible" && void run();
    const onOffline = () => engine.markOnline(false);
    void run();
    const timer = setInterval(run, 5 * 60_000);
    window.addEventListener("online", run);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("online", run);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!status) return null;
  const waiting = status.pending === 1 ? "1 change waiting to sync" : `${status.pending} changes waiting to sync`;
  if (!status.online) {
    return (
      <Link href="/settings/sync" role="status" data-testid="offline-banner" className="block bg-surface-raised px-4 py-1.5 text-center text-xs text-muted md:px-8">
        Offline · {status.pending > 0 ? waiting : "showing saved data"}
      </Link>
    );
  }
  if (status.conflicts > 0) {
    return (
      <Link href="/settings/sync" role="status" data-testid="offline-banner" className="block bg-danger/10 px-4 py-1.5 text-center text-xs text-danger md:px-8">
        {status.conflicts === 1 ? "1 change needs your choice" : `${status.conflicts} changes need your choice`}
      </Link>
    );
  }
  return null;
}
