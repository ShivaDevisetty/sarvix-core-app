"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import type { VaultDevice, VaultEvent, VaultSettings } from "@/contract/vault";
import { ApiCallError, api, messageOf } from "@/lib/api-client";
import { AAD } from "../crypto";
import { createVaultPasskey, forgetPasskey, passkeysSupported, rememberPasskey, savedPasskey } from "../passkey";
import { changeMasterPassword, changeViewPassword, deviceRegistration, newId, newRecoveryKey, sealBrowse, updateSettingsLocally, vaultStatus } from "../session";
import { estimateStrength } from "../strength";
import { ResetVault } from "./gate";
import type { Collection } from "./use-vault-data";
import { useViewPassword } from "./view-prompt";

export function VaultSettingsPanel({ collections, setCollections }: { collections: Collection[]; setCollections: (c: Collection[]) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <GeneralSettings />
      <QuickUnlock />
      <Collections collections={collections} setCollections={setCollections} />
      <ChangePasswords />
      <RecoveryKeyCard />
      <Activity />
      <ResetVault />
    </div>
  );
}

function GeneralSettings() {
  const [settings, setSettings] = useState<VaultSettings | undefined>(vaultStatus()?.settings);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  if (!settings) return null;

  const save = async (patch: Partial<VaultSettings>) => {
    setError(undefined);
    try {
      const next = await api<VaultSettings>("/api/v1/vault/settings", { method: "PATCH", body: patch });
      setSettings(next);
      updateSettingsLocally(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const choice = (label: string, key: keyof VaultSettings, options: [number, string][], hint?: string) => (
    <Field label={label} hint={hint}>
      <Select value={settings[key]} onChange={(e) => save({ [key]: Number(e.target.value) })}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <Card title="Vault settings">
      <div className="grid gap-3 sm:grid-cols-2">
        {choice("Lock after inactivity", "autoLockMinutes", [1, 2, 5, 10, 15, 30, 60].map((m) => [m, `${m} minute${m > 1 ? "s" : ""}`]), "The Vault also locks when this tab is hidden for a minute.")}
        {choice("Clear copied secrets after", "clipboardSeconds", [10, 20, 30, 60, 90, 120].map((s) => [s, `${s} seconds`]))}
        {choice("Previous passwords kept per item", "historyKeep", [2, 3, 5, 10, 20].map((n) => [n, String(n)]))}
        {choice("Backup reminder", "backupReminderDays", [[0, "Off"], [7, "Every week"], [30, "Every month"], [90, "Every 3 months"]], "A reminder appears in your Calendar.")}
        {choice("My IDs: count as expiring", "idWarningDays", [30, 60, 90, 180].map((d) => [d, `${d} days ahead`]))}
      </div>
      {saved && <p className="text-xs text-muted" role="status">Saved.</p>}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

function QuickUnlock() {
  const [devices, setDevices] = useState<VaultDevice[]>([]);
  const [master, setMaster] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [mine, setMine] = useState<ReturnType<typeof savedPasskey>>(null);
  const [supported, setSupported] = useState(false);

  const load = useCallback(() => {
    void api<{ devices: VaultDevice[] }>("/api/v1/vault/devices")
      .then((r) => setDevices(r.devices))
      .catch((e) => setError(messageOf(e)));
  }, []);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only values, read after hydration
    setMine(savedPasskey());
    setSupported(passkeysSupported());
  }, [load]);

  const add = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const id = newId();
      const label = `${navigator.platform || "This browser"} passkey`;
      const { credentialId, secret } = await createVaultPasskey(label);
      const reg = await deviceRegistration(id, secret, master);
      secret.fill(0);
      await api("/api/v1/vault/devices", { method: "POST", body: { id, kind: "passkey", label, credentialId, ...reg } });
      rememberPasskey({ deviceId: id, credentialId });
      setMine({ deviceId: id, credentialId });
      setMaster("");
      load();
    } catch (e) {
      setError(e instanceof ApiCallError && e.code === "wrong_master_password" ? "That is not your master password." : messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id?: string) => {
    if (!id && !confirm("Turn off quick unlock on every device and browser?")) return;
    try {
      await api(id ? `/api/v1/vault/devices/${id}` : "/api/v1/vault/devices", { method: "DELETE" });
      if (!id || id === mine?.deviceId) {
        forgetPasskey();
        setMine(null);
      }
      load();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Card
      title="Quick unlock"
      description="Unlock the Vault list with a passkey (fingerprint, face or device PIN) instead of the master password. Revealing or copying a secret still needs the view password."
    >
      {devices.length > 0 && (
        <ul className="flex flex-col gap-2">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <span>
                {d.label} {d.id === mine?.deviceId && <span className="text-xs text-muted">(this browser)</span>}
                <span className="block text-xs text-muted">{d.lastUsedAt ? `Last used ${new Date(d.lastUsedAt).toLocaleString()}` : "Not used yet"}</span>
              </span>
              <Button variant="ghost" onClick={() => revoke(d.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!supported ? (
        <p className="text-sm text-muted">This browser does not support passkeys.</p>
      ) : mine ? (
        <p className="text-sm text-muted">Passkey unlock is on for this browser.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Master password">
            <Input type="password" autoComplete="current-password" value={master} onChange={(e) => setMaster(e.target.value)} />
          </Field>
          <Button onClick={add} disabled={busy || !master}>
            {busy ? "Waiting for the passkey…" : "Add a passkey for this browser"}
          </Button>
        </div>
      )}
      {devices.length > 1 && (
        <Button variant="secondary" onClick={() => revoke()} className="self-start">
          Turn off quick unlock everywhere
        </Button>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

function Collections({ collections, setCollections }: { collections: Collection[]; setCollections: (c: Collection[]) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const id = newId();
      await api("/api/v1/vault/collections", { method: "POST", body: { id, nameBlob: await sealBrowse(AAD.collection(id), trimmed) } });
      setCollections([...collections, { id, name: trimmed }]);
      setName("");
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const rename = async (c: Collection) => {
    const next = window.prompt("New name", c.name)?.trim();
    if (!next || next === c.name) return;
    try {
      await api(`/api/v1/vault/collections/${c.id}`, { method: "PATCH", body: { nameBlob: await sealBrowse(AAD.collection(c.id), next) } });
      setCollections(collections.map((x) => (x.id === c.id ? { ...x, name: next } : x)));
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const remove = async (c: Collection) => {
    if (!confirm(`Delete the collection "${c.name}"? Its items stay in the Vault.`)) return;
    try {
      await api(`/api/v1/vault/collections/${c.id}`, { method: "DELETE" });
      setCollections(collections.filter((x) => x.id !== c.id));
    } catch (err) {
      setError(messageOf(err));
    }
  };

  return (
    <Card title="Collections" description="Group items, for example Family or Work. Collection names are encrypted.">
      <ul className="flex flex-col gap-1">
        {collections.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{c.name}</span>
            <span className="flex gap-1">
              <Button variant="ghost" onClick={() => rename(c)}>
                Rename
              </Button>
              <Button variant="ghost" onClick={() => remove(c)}>
                Delete
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection" maxLength={60} className="flex-1" />
        <Button type="submit" variant="secondary" disabled={!name.trim()}>
          Add
        </Button>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}

function ChangePasswords() {
  const [which, setWhich] = useState<"master" | "view">("master");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmNext, setConfirmNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const problem =
    next.length < 12
      ? "At least 12 characters."
      : estimateStrength(next).score < 2
        ? "Choose a stronger password."
        : next !== confirmNext
          ? "The confirmation does not match."
          : next === current
            ? "The new password must be different."
            : undefined;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true);
    setError(undefined);
    setDone(undefined);
    try {
      if (which === "master") await changeMasterPassword(current, next);
      else await changeViewPassword(current, next);
      setDone(
        which === "master"
          ? "Master password changed. Quick unlock was turned off on every device; add your passkey again if you want it."
          : "View password changed. Older backups still open with the view password they were made with.",
      );
      setCurrent("");
      setNext("");
      setConfirmNext("");
    } catch (err) {
      if (err instanceof ApiCallError && err.code === "same_passwords") setError("The master and view passwords must be different.");
      else if (err instanceof ApiCallError && /wrong_(master|view)_password/.test(err.code)) setError("The current password is wrong.");
      else setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Change a password">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Which password">
          <Select value={which} onChange={(e) => setWhich(e.target.value as "master" | "view")}>
            <option value="master">Master password (unlocks the Vault)</option>
            <option value="view">View password (reveals secrets)</option>
          </Select>
        </Field>
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </Field>
        <Field label="New password" hint={next ? estimateStrength(next).label : "At least 12 characters"}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </Field>
        <Field label="Confirm new password">
          <Input type="password" autoComplete="new-password" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} required />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        {done && <Alert tone="success">{done}</Alert>}
        <Button type="submit" disabled={busy || !current || !next} className="self-start">
          {busy ? "Changing…" : "Change password"}
        </Button>
      </form>
    </Card>
  );
}

function RecoveryKeyCard() {
  const askView = useViewPassword();
  const [key, setKey] = useState<string>();
  const make = () =>
    askView("Enter your view password to make a new recovery key. The old one stops working.", newRecoveryKey).then((k) => k && setKey(k));
  return (
    <Card title="Recovery key" description="Lost your old recovery key, or think someone saw it? Make a new one; the old one stops working at once.">
      {key ? (
        <>
          <pre className="select-all rounded-lg border border-border bg-surface-raised p-4 text-center font-mono break-all whitespace-pre-wrap">{key}</pre>
          <p className="text-sm text-muted">Save it somewhere safe and offline. It is shown only now.</p>
          <Button variant="secondary" onClick={() => setKey(undefined)} className="self-start">
            I have saved it
          </Button>
        </>
      ) : (
        <Button variant="secondary" onClick={make} className="self-start">
          Make a new recovery key
        </Button>
      )}
    </Card>
  );
}

const EVENT_LABELS: Record<string, string> = {
  unlock: "Unlocked",
  unlock_failed: "Wrong master password",
  view_failed: "Wrong view password",
  lockout: "Locked after too many wrong passwords",
  reveal: "Secret revealed",
  copy: "Secret copied",
  create: "Item added",
  update: "Item changed",
  delete: "Item deleted",
  restore: "Item restored",
};

function Activity() {
  const [events, setEvents] = useState<VaultEvent[] | null>(null);
  const [error, setError] = useState<string>();
  const load = () =>
    api<{ events: VaultEvent[] }>("/api/v1/vault/events")
      .then((r) => setEvents(r.events))
      .catch((e) => setError(messageOf(e)));
  return (
    <Card title="Activity history" description="Unlocks, reveals, copies and changes. Values are never recorded.">
      {events === null ? (
        <Button variant="secondary" onClick={load} className="self-start">
          Show activity
        </Button>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted">No activity yet.</p>
      ) : (
        <ul className="max-h-80 overflow-y-auto text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex justify-between gap-3 border-b border-border py-1.5 last:border-0">
              <span>
                {EVENT_LABELS[e.kind] ?? e.kind.replace(/_/g, " ")}
                {e.detail && <span className="text-muted"> · {e.detail}</span>}
              </span>
              <time className="shrink-0 text-xs text-muted">{new Date(e.createdAt).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}
