"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import type { GoogleCalendarStatus, GoogleSyncResult } from "@/contract/calendar";
import { api, messageOf } from "@/lib/api-client";
import { MANAGED_MODULES, MODULE_NAMES } from "@/lib/managed-events";
import { useLoad } from "@/modules/life/ui/kit";

/** Calendar › Google Calendar: connect, choose what syncs, sync now, disconnect (docs/adr/0018). */
export function GoogleSync({ onChanged }: { onChanged: () => void }) {
  const { data, error, reload, setData } = useLoad<GoogleCalendarStatus>("/api/v1/calendars/google");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const m = await fn();
      if (m) setMessage(m);
      onChanged();
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const update = (body: Record<string, unknown>) =>
    run(async () => {
      setData(await api<GoogleCalendarStatus>("/api/v1/calendars/google", { method: "PATCH", body }));
    });

  if (!data) return error ? <p className="text-xs text-muted">{error}</p> : null;
  const conn = data.connection;

  return (
    <section aria-label="Google Calendar" className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-sm">
      <p className="font-medium">Google Calendar</p>
      {!conn ? (
        <>
          <p className="text-xs text-muted">
            {data.available ? "Bring in your Google calendars and keep a copy of your Sarvix events in Google." : "Not set up on this server yet."}
          </p>
          {data.available && (
            <Button
              variant="secondary"
              className="min-h-9"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  window.location.href = (await api<{ url: string }>("/api/v1/calendars/google/connect", { method: "POST" })).url;
                })
              }
            >
              Connect Google Calendar
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="truncate text-xs text-muted">{conn.accountEmail}</p>
          {conn.status === "reconnect" ? (
            <Button variant="secondary" className="min-h-9" disabled={busy} onClick={() => run(async () => void (window.location.href = (await api<{ url: string }>("/api/v1/calendars/google/connect", { method: "POST" })).url))}>
              Reconnect
            </Button>
          ) : (
            <>
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 text-xs font-medium text-muted">Bring into Sarvix</legend>
                {conn.calendars.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={c.imported}
                      disabled={busy}
                      onChange={(e) =>
                        update({ importCalendarIds: conn.calendars.filter((x) => (x.id === c.id ? e.target.checked : x.imported)).map((x) => x.id) })
                      }
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                ))}
              </fieldset>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="size-4" checked={conn.exportEnabled} disabled={busy} onChange={(e) => update({ exportEnabled: e.target.checked })} />
                Copy my Sarvix events to Google
              </label>
              {conn.exportEnabled && (
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-xs text-muted">Also copy, with general titles only (like &ldquo;Document renewal&rdquo;):</legend>
                  {MANAGED_MODULES.map((m) => (
                    <label key={m} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={conn.exportModules.includes(m)}
                        disabled={busy}
                        onChange={(e) => update({ exportModules: e.target.checked ? [...conn.exportModules, m] : conn.exportModules.filter((x) => x !== m) })}
                      />
                      {MODULE_NAMES[m].open}
                    </label>
                  ))}
                </fieldset>
              )}
              <Button
                variant="secondary"
                className="min-h-9"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await api<GoogleSyncResult>("/api/v1/calendars/google/sync", { method: "POST" });
                    await reload();
                    return r.imported + r.exported + r.removed === 0 ? "Up to date." : `Synced: ${r.imported} in, ${r.exported} out, ${r.removed} removed.`;
                  })
                }
              >
                Sync now
              </Button>
            </>
          )}
          {conn.lastError && <p className="text-xs text-danger">{conn.lastError}</p>}
          {conn.syncedAt && <p className="text-xs text-muted">Last synced {new Date(conn.syncedAt).toLocaleString()}</p>}
          <button
            className="self-start text-xs text-danger underline"
            disabled={busy}
            onClick={() => {
              if (!confirm("Disconnect Google Calendar? Calendars brought in from Google are removed from Sarvix; your Google calendars are not changed.")) return;
              const removeCopies = confirm("Also delete the \"Sarvix\" calendar of copies from Google?");
              void run(async () => {
                await api(`/api/v1/calendars/google${removeCopies ? "?removeCopies=1" : ""}`, { method: "DELETE" });
                await reload();
              });
            }}
          >
            Disconnect
          </button>
        </>
      )}
      {message && (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      )}
    </section>
  );
}
