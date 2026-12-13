"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import type { VaultStatus } from "@/contract/vault";
import { ApiCallError, messageOf } from "@/lib/api-client";
import { forgetPasskey, passkeySecret, passkeysSupported, savedPasskey } from "../passkey";
import {
  confirmRecoverySaved,
  getStatus,
  isUnlocked,
  lock,
  newRecoveryKey,
  recoverVault,
  resetVault,
  setupVault,
  subscribe,
  unlockWithDeviceSecret,
  unlockWithMaster,
  vaultStatus,
} from "../session";
import { estimateStrength } from "../strength";
import { useViewPassword, ViewPromptProvider } from "./view-prompt";

export const useUnlocked = () => useSyncExternalStore(subscribe, isUnlocked, () => false);

/**
 * Shows setup, unlock or recovery until the Vault is unlocked, then the
 * children. Used by the Vault and My IDs, which share the Vault's keys.
 */
export function VaultGate({ children, module = "Vault" }: { children: ReactNode; module?: "Vault" | "My IDs" }) {
  const unlocked = useUnlocked();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [error, setError] = useState<string>();
  const [recoveryKey, setRecoveryKey] = useState<string>();

  const refresh = useCallback(() => {
    getStatus()
      .then(setStatus)
      .catch((e) => setError(messageOf(e)));
  }, []);
  useEffect(refresh, [refresh, unlocked]);

  if (recoveryKey) return <RecoveryKit recoveryKey={recoveryKey} onDone={() => setRecoveryKey(undefined)} />;
  if (unlocked) {
    return (
      <ViewPromptProvider>
        {vaultStatus()?.recoveryConfirmed === false && <RecoveryReminder onNewKey={setRecoveryKey} />}
        {children}
      </ViewPromptProvider>
    );
  }
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!status) return <p className="text-sm text-muted">Loading…</p>;
  if (!status.exists) return <Setup module={module} onCreated={setRecoveryKey} />;
  return <Unlock status={status} module={module} onChanged={refresh} />;
}

export function LockButton() {
  return (
    <Button variant="secondary" onClick={lock} title="Lock now">
      🔒 Lock
    </Button>
  );
}

function StrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const s = estimateStrength(password);
  const colours = ["bg-danger", "bg-danger", "bg-orange-400", "bg-success", "bg-success"];
  return (
    <div className="flex flex-col gap-1" aria-live="polite">
      <div className="flex gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i < Math.max(1, s.score) ? colours[s.score] : "bg-surface-raised"}`} />
        ))}
      </div>
      <span className="text-xs text-muted">
        {s.label}
        {s.warnings.length ? ` · ${s.warnings[0]}` : ""}
      </span>
    </div>
  );
}

const MIN_LENGTH = 12;

function PasswordPair({ label, value, confirm, onValue, onConfirm, hint }: { label: string; value: string; confirm: string; onValue: (v: string) => void; onConfirm: (v: string) => void; hint: string }) {
  return (
    <div className="flex flex-col gap-3">
      <Field label={label} hint={hint}>
        <Input type="password" autoComplete="new-password" value={value} onChange={(e) => onValue(e.target.value)} minLength={MIN_LENGTH} required />
      </Field>
      <StrengthMeter password={value} />
      <Field label={`Confirm ${label.toLowerCase()}`} error={confirm && confirm !== value ? "Does not match" : undefined}>
        <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => onConfirm(e.target.value)} required />
      </Field>
    </div>
  );
}

function passwordProblems(master: string, master2: string, view: string, view2: string) {
  if (master.length < MIN_LENGTH || view.length < MIN_LENGTH) return `Both passwords need at least ${MIN_LENGTH} characters.`;
  if (estimateStrength(master).score < 2 || estimateStrength(view).score < 2) return "Choose stronger passwords: longer, or a few random words.";
  if (master !== master2 || view !== view2) return "The confirmations do not match.";
  if (master === view) return "The view password must be different from the master password.";
}

function Setup({ module, onCreated }: { module: string; onCreated: (recoveryKey: string) => void }) {
  const [master, setMaster] = useState("");
  const [master2, setMaster2] = useState("");
  const [view, setView] = useState("");
  const [view2, setView2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const problem = passwordProblems(master, master2, view, view2);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true);
    setError(undefined);
    try {
      onCreated(await setupVault(master, view));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Card
        title={`Set up your ${module === "My IDs" ? "Vault for My IDs" : "Vault"}`}
        description="Passwords, secrets and ID numbers are encrypted on this device before they reach Sarvix. Two passwords protect them:"
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            The <strong className="text-text">master password</strong> unlocks the Vault so you can see your list.
          </li>
          <li>
            The <strong className="text-text">view password</strong> is asked again every time you reveal, copy or change a secret.
          </li>
          <li>They are separate from your Sarvix sign-in. Sarvix cannot reset them: if you lose them and your recovery key, the data cannot be opened.</li>
        </ul>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <PasswordPair label="Master password" hint="At least 12 characters. A few random words work well." value={master} confirm={master2} onValue={setMaster} onConfirm={setMaster2} />
          <PasswordPair label="View password" hint="Different from the master password." value={view} confirm={view2} onValue={setView} onConfirm={setView2} />
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" disabled={busy || Boolean(problem)}>
            {busy ? "Creating keys… (this takes a few seconds)" : "Create my Vault"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

function RecoveryKit({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const print = () => {
    const w = window.open("", "_blank", "noopener=no,width=640,height=720");
    if (!w) return;
    w.document.title = "Sarvix Vault recovery kit";
    const body = w.document.body;
    body.style.fontFamily = "system-ui, sans-serif";
    body.style.padding = "2rem";
    const h = w.document.createElement("h1");
    h.textContent = "Sarvix Vault recovery kit";
    const p = w.document.createElement("p");
    p.textContent = `Created ${new Date().toLocaleDateString()}. Keep this somewhere safe and offline. With it you can set new Vault passwords if you forget them. Anyone who has it and can sign in to your Sarvix account can open your Vault.`;
    const code = w.document.createElement("pre");
    code.textContent = recoveryKey;
    code.style.fontSize = "1.25rem";
    code.style.padding = "1rem";
    code.style.border = "2px solid #000";
    code.style.whiteSpace = "pre-wrap";
    body.append(h, p, code);
    w.print();
  };
  const done = async () => {
    setBusy(true);
    try {
      await confirmRecoverySaved();
      onDone();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Card title="Save your recovery key" description="This is the only way back in if you forget your Vault passwords. Sarvix cannot recover it for you, and it is shown only now.">
        <pre className="select-all rounded-lg border border-border bg-surface-raised p-4 text-center font-mono text-base leading-relaxed break-all whitespace-pre-wrap">{recoveryKey}</pre>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={print}>
            Print recovery kit
          </Button>
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(recoveryKey)}>
            Copy
          </Button>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>I have saved my recovery key somewhere safe, away from this device.</span>
        </label>
        {error && <Alert tone="error">{error}</Alert>}
        <Button onClick={done} disabled={!saved || busy}>
          Continue
        </Button>
      </Card>
    </div>
  );
}

function RecoveryReminder({ onNewKey }: { onNewKey: (key: string) => void }) {
  const askView = useViewPassword();
  return (
    <div className="mb-4">
      <Alert tone="error">
        <span className="flex flex-wrap items-center justify-between gap-2">
          You have not confirmed saving a recovery key. Without one, forgotten passwords mean losing everything in the Vault.
          <Button variant="secondary" onClick={() => askView("Make a new recovery key. Any earlier one stops working.", newRecoveryKey).then((k) => k && onNewKey(k))}>
            Make a recovery key
          </Button>
        </span>
      </Alert>
    </div>
  );
}

function Unlock({ status, module, onChanged }: { status: VaultStatus; module: string; onChanged: () => void }) {
  const [master, setMaster] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [mode, setMode] = useState<"unlock" | "recover">("unlock");
  const [passkey, setPasskey] = useState<ReturnType<typeof savedPasskey>>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only value, read after hydration
  useEffect(() => setPasskey(passkeysSupported() ? savedPasskey() : null), []);
  const lockedUntil = status.lockedUntil ? new Date(status.lockedUntil) : null;

  const fail = (err: unknown) => {
    if (err instanceof ApiCallError && err.code === "wrong_master_password") setError("That is not your master password.");
    else if (err instanceof ApiCallError && err.code === "device_revoked") {
      forgetPasskey();
      setPasskey(null);
      setError("Passkey unlock was turned off for this browser. Use the master password.");
    } else setError(messageOf(err));
    onChanged();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await unlockWithMaster(master);
    } catch (err) {
      fail(err);
    } finally {
      setMaster("");
      setBusy(false);
    }
  };

  const withPasskey = async () => {
    if (!passkey) return;
    setBusy(true);
    setError(undefined);
    try {
      const secret = await passkeySecret(passkey);
      await unlockWithDeviceSecret(passkey.deviceId, secret);
      secret.fill(0);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  if (mode === "recover") return <Recover onCancel={() => setMode("unlock")} />;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Card title={`${module} is locked`} description="Enter your master password to see your list. Secrets still need the view password.">
        {lockedUntil && lockedUntil > new Date() && (
          <Alert tone="error">Too many wrong passwords. Try again after {lockedUntil.toLocaleTimeString()}.</Alert>
        )}
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Master password">
            <Input type="password" autoComplete="current-password" value={master} onChange={(e) => setMaster(e.target.value)} autoFocus required />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" disabled={busy || !master}>
            {busy ? "Unlocking…" : "Unlock"}
          </Button>
          {passkey && (
            <Button type="button" variant="secondary" onClick={withPasskey} disabled={busy}>
              Unlock with passkey
            </Button>
          )}
        </form>
        <button type="button" className="self-start text-sm text-primary underline" onClick={() => setMode("recover")}>
          Forgot your passwords?
        </button>
      </Card>
    </div>
  );
}

function Recover({ onCancel }: { onCancel: () => void }) {
  const [key, setKey] = useState("");
  const [master, setMaster] = useState("");
  const [master2, setMaster2] = useState("");
  const [view, setView] = useState("");
  const [view2, setView2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const problem = passwordProblems(master, master2, view, view2);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true);
    setError(undefined);
    try {
      await recoverVault(key, master, view);
    } catch (err) {
      setError(err instanceof ApiCallError && err.code === "wrong_recovery_key" ? "That recovery key does not match this Vault." : messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Card
        title="Recover your Vault"
        description="Enter the recovery key you saved when you set up the Vault, then choose new passwords. Quick unlock is turned off on every device."
      >
        <form onSubmit={submit} className="flex flex-col gap-5">
          <Field label="Recovery key" hint="52 letters and digits; spaces and dashes are fine.">
            <Input value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required className="font-mono" />
          </Field>
          <PasswordPair label="New master password" hint="At least 12 characters." value={master} confirm={master2} onValue={setMaster} onConfirm={setMaster2} />
          <PasswordPair label="New view password" hint="Different from the master password." value={view} confirm={view2} onValue={setView} onConfirm={setView2} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onCancel}>
              Back
            </Button>
            <Button type="submit" disabled={busy || Boolean(problem) || !key}>
              {busy ? "Recovering…" : "Set new passwords"}
            </Button>
          </div>
        </form>
      </Card>
      <ResetVault />
    </div>
  );
}

/** Last resort when every password and the recovery key are lost. */
export function ResetVault() {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const reset = async () => {
    setBusy(true);
    try {
      await resetVault();
      location.reload();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Card
      title="Delete the Vault and start again"
      description="If you have lost your passwords and your recovery key, nobody can open the Vault, including Sarvix. Deleting it removes every Vault item, every My IDs document and their encrypted attachments for good."
    >
      <Field label='Type "DELETE MY VAULT" to confirm'>
        <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button variant="danger" disabled={confirm !== "DELETE MY VAULT" || busy} onClick={reset}>
        Delete everything in the Vault
      </Button>
    </Card>
  );
}
