"use client";

import { useCallback, useEffect, useState } from "react";
import { useOfflineStatus } from "@/components/offline-sync";
import { Alert, Button, Card } from "@/components/ui";
import { messageOf, offlineEngine, send, syncNow } from "@/lib/api-client";
import { canKeepBoth, type ConflictChoice, describeOp, moduleLabel, type PendingOp, type SyncConflict } from "@/lib/offline/engine";

const HIDDEN = new Set(["id", "createdAt", "updatedAt", "version", "userId", "deletedAt", "authView", "_local"]);

function Fields({ record }: { record: Record<string, unknown> | null }) {
  if (!record) return <p className="text-sm text-muted">Deleted on another device.</p>;
  const rows = Object.entries(record).filter(([k, v]) => !HIDDEN.has(k) && v !== null && v !== "" && typeof v !== "object");
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words">{String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConflictCard({ conflict, onChoose }: { conflict: SyncConflict; onChoose: (c: SyncConflict, choice: ConflictChoice) => void }) {
  const mine = { ...(conflict.op.base ?? {}), ...(typeof conflict.op.body === "object" && conflict.op.body ? (conflict.op.body as Record<string, unknown>) : {}) };
  return (
    <li data-testid={`conflict-${conflict.id}`} className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <p className="font-medium">{describeOp(conflict.op)}</p>
      <p className="text-sm text-muted">
        {conflict.kind === "changed" ? "Changed on another device after you edited it here." : conflict.kind === "deletedElsewhere" ? "Deleted on another device." : conflict.message}
      </p>
      {conflict.kind === "changed" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase text-muted">This browser</p>
            <Fields record={conflict.op.method === "DELETE" ? null : mine} />
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase text-muted">Other device</p>
            <Fields record={conflict.theirs} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onChoose(conflict, "keepMine")}>Keep mine</Button>
        {canKeepBoth(conflict) && (
          <Button variant="secondary" onClick={() => onChoose(conflict, "keepBoth")}>
            Keep both
          </Button>
        )}
        <Button variant="ghost" onClick={() => onChoose(conflict, "keepTheirs")}>
          {conflict.kind === "rejected" ? "Discard my change" : "Keep theirs"}
        </Button>
      </div>
    </li>
  );
}

/** Settings › Sync and offline: status, waiting changes, conflicts and the offline store. */
export function SyncScreen() {
  const status = useOfflineStatus();
  const [pending, setPending] = useState<PendingOp[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [saved, setSaved] = useState<Record<string, number>>({});
  const [size, setSize] = useState(0);
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const engine = offlineEngine();

  const load = useCallback(async () => {
    if (!engine) return;
    setPending(await engine.pending());
    setConflicts(await engine.conflicts());
    setSaved(await engine.savedByModule());
    setSize(await engine.store.size());
  }, [engine]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial read of the local store
    void load();
  }, [load, status?.pending, status?.conflicts]);

  if (!engine) return <Alert>This browser can&apos;t keep data for offline use.</Alert>;

  const run = async (fn: () => Promise<string | undefined>) => {
    setBusy(true);
    try {
      setMessage(await fn());
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setBusy(false);
      await load();
    }
  };

  const syncAction = () =>
    run(async () => {
      const r = await syncNow();
      if (!r) return undefined;
      if (r.offline) return "Still offline. Changes will be sent when you reconnect.";
      if (r.signedOut) return "You've been signed out. Sign in again to send waiting changes.";
      if (r.conflicts > 0) return `${r.conflicts} change${r.conflicts === 1 ? "" : "s"} need${r.conflicts === 1 ? "s" : ""} your choice.`;
      return r.applied > 0 ? `Sent ${r.applied} change${r.applied === 1 ? "" : "s"}.` : "Up to date.";
    });

  const lastSync = status?.lastSync ? new Date(status.lastSync).toLocaleString() : "Never";
  const savedModules = Object.entries(saved).filter(([m]) => m !== "home" && m !== "search");

  return (
    <div className="flex flex-col gap-4">
      <Card title={status?.online === false ? "Offline" : "Online"} description={`Last synced: ${lastSync}`}>
        <div className="flex flex-wrap items-center gap-3">
          <Button data-testid="sync-now" onClick={syncAction} disabled={busy}>
            Sync now
          </Button>
          {message && (
            <p data-testid="sync-message" role="status" className="text-sm text-muted">
              {message}
            </p>
          )}
        </div>
      </Card>

      {conflicts.length > 0 && (
        <Card title="Needs your choice" description="These were changed here and on another device. Nothing is overwritten until you choose.">
          <ul className="flex flex-col gap-3">
            {conflicts.map((c) => (
              <ConflictCard key={c.id} conflict={c} onChoose={(c, choice) => run(async () => (await engine.resolve(c, choice, send), "Done."))} />
            ))}
          </ul>
        </Card>
      )}

      <Card title={pending.length === 0 ? "No changes waiting" : `${pending.length} change${pending.length === 1 ? "" : "s"} waiting`}>
        {pending.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {pending.map((op) => (
              <li key={op.opId}>{describeOp(op)}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Available offline in this browser"
        description="Saved, encrypted, in this browser profile. It protects against someone reading the profile's files, not against harmful software running in the browser."
      >
        {savedModules.length === 0 ? (
          <p className="text-sm text-muted">Nothing saved yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-sm">
            {savedModules.map(([m, n]) => (
              <li key={m} className="rounded-full border border-border px-3 py-1">
                {moduleLabel(m)} · {n}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">About {Math.max(1, Math.round(size / 1024))} KB used.</p>
        <div className="mt-3">
          <Button
            variant="secondary"
            data-testid="clear-offline"
            disabled={busy}
            onClick={() => run(async () => (await engine.clear(), "Saved data removed. Waiting changes were kept."))}
          >
            Clear offline data
          </Button>
        </div>
      </Card>

      <Card title="Vault offline" description="Lets this browser open the Vault and the secrets you have already viewed without a connection. Everything stays encrypted; your passwords are never stored.">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-testid="vault-offline"
            checked={status?.vaultOffline ?? false}
            onChange={(e) => run(async () => (await engine.setVaultOffline(e.target.checked), undefined))}
          />
          Open the Vault offline in this browser
        </label>
      </Card>
    </div>
  );
}
