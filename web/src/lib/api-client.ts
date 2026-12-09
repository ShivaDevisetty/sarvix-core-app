"use client";

import { cacheableGet, isNetworkError, type Json, OfflineEngine, queueable, type Sender, type SyncReport, vaultCacheable } from "./offline/engine";
import { EncryptedIdbStore } from "./offline/store";

/** Thrown by `api` for non-2xx responses; carries the ApiError code. */
export class ApiCallError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let engine: OfflineEngine | null | undefined;

/** The browser's offline store (docs/adr/0006); null where IndexedDB is missing. */
export function offlineEngine(): OfflineEngine | null {
  if (engine === undefined) {
    engine = typeof window !== "undefined" && "indexedDB" in window && crypto?.subtle ? new OfflineEngine(new EncryptedIdbStore()) : null;
  }
  return engine;
}

/** For tests: replaces the engine (null turns offline support off). */
export function setOfflineEngine(next: OfflineEngine | null) {
  engine = next;
}

/** Plain fetch to the app's own API with the session cookie. */
export const send: Sender = (method, path, init = {}) =>
  fetch(path, {
    method,
    headers: { ...(init.body === undefined || init.body === null ? {} : { "content-type": "application/json" }), ...init.headers },
    body: init.body === undefined || init.body === null ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
  });

async function check<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string } }).error;
    throw new ApiCallError(res.status, error?.code ?? "error", error?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

const offlineError = (message = "You're offline, and this hasn't been saved in this browser yet. It will be once you reconnect.") =>
  new ApiCallError(0, "offline", message);

/**
 * JSON call to the app's own API with the session cookie. Reads fall back to
 * the copy saved in this browser when the network is down; writes made
 * offline wait in the outbox and return the change as it will look (see
 * OfflineEngine). A call that can't work offline throws with code `offline`.
 */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const e = offlineEngine();
  if (!e || !path.startsWith("/api/v1/")) return check<T>(await send(method, path, { body: init.body }));

  if (method === "GET") {
    const cacheable = cacheableGet(path);
    if (cacheable && (await e.hasPending())) await syncNow();
    let res: Response;
    try {
      res = await send("GET", path);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      e.markOnline(false);
      const saved = cacheable ? await e.cached(path) : null;
      if (saved) return saved as T;
      throw offlineError();
    }
    e.markOnline(true);
    const result = await check<Json>(res);
    if (cacheable && result) await e.remember(path, result);
    return result as T;
  }

  if (vaultCacheable(path)) {
    const keep = await e.vaultOffline();
    try {
      const res = await send(method, path, { body: init.body });
      e.markOnline(true);
      const result = await check<Json>(res);
      if (keep && result) await e.rememberPost(path, result);
      return result as T;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      e.markOnline(false);
      const saved = keep ? await e.cachedPost(path) : null;
      if (!saved) {
        throw offlineError(
          keep
            ? "This item hasn't been opened in this browser yet, so it needs a connection."
            : "Opening the Vault offline is off. Turn it on in Settings › Sync and offline.",
        );
      }
      if (path.endsWith("/unlock") && (await e.failedUnlocks()) >= 5) throw new ApiCallError(429, "locked", "Too many attempts. Connect to the internet to unlock.");
      return saved as T;
    }
  }

  if (!queueable(method, path, init.body)) {
    try {
      const res = await send(method, path, { body: init.body });
      e.markOnline(true);
      return await check<T>(res);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      e.markOnline(false);
      throw offlineError("This needs an internet connection.");
    }
  }

  const op = await e.prepare(method, path, init.body);
  if (await e.hasPending()) {
    const queued = await e.enqueue(op);
    const result = await e.applyLocally(queued);
    void syncNow();
    return result as T;
  }
  let res: Response;
  try {
    res = await send(method, path, { body: op.body, headers: { "idempotency-key": op.opId } });
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    e.markOnline(false);
    return (await e.applyLocally(await e.enqueue(op))) as T;
  }
  e.markOnline(true);
  const result = await check<Json>(res);
  await e.confirmed(op, result ?? {});
  return result as T;
}

/** Sends waiting changes and refreshes saved data. Safe to call often. */
export async function syncNow(): Promise<SyncReport | null> {
  const e = offlineEngine();
  if (!e) return null;
  const report = await e.sync(send);
  // A session ended elsewhere: with nothing waiting, nothing is kept.
  if (report.signedOut && !(await e.hasPending())) await clearOfflineData();
  return report;
}

/** Removes everything kept for offline use (sign-out). */
export async function clearOfflineData() {
  await offlineEngine()?.clear(true);
  if (typeof caches !== "undefined") {
    for (const name of await caches.keys()) if (name.startsWith("sarvix-pages")) await caches.delete(name);
  }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong");

/** The service worker; production builds also turn on its offline page cache. */
export const SERVICE_WORKER_URL = process.env.NODE_ENV === "production" ? "/sw.js?offline=1" : "/sw.js";
