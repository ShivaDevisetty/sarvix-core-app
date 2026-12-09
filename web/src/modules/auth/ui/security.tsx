"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { authClient, errorMessage } from "../client";

type Status = { tone: "error" | "success"; text: string } | undefined;

export function ChangePasswordCard() {
  const [status, setStatus] = useState<Status>();
  const [pending, setPending] = useState(false);
  return (
    <Card title="Password" description="Changing it signs you out on your other devices.">
      {status && <Alert tone={status.tone}>{status.text}</Alert>}
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
          if (data.newPassword !== data.confirm) return setStatus({ tone: "error", text: "The new passwords don't match." });
          setPending(true);
          const { error } = await authClient.changePassword({
            currentPassword: data.currentPassword,
            newPassword: data.newPassword,
            revokeOtherSessions: true,
          });
          setPending(false);
          if (error) return setStatus({ tone: "error", text: errorMessage(error) });
          form.reset();
          setStatus({ tone: "success", text: "Password changed. Other devices were signed out." });
        }}
      >
        <Field label="Current password">
          <Input name="currentPassword" type="password" autoComplete="current-password" required />
        </Field>
        <Field label="New password" hint="At least 10 characters.">
          <Input name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} />
        </Field>
        <Field label="Confirm new password">
          <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
        </Field>
        <Button type="submit" disabled={pending} className="w-fit">
          Change password
        </Button>
      </form>
    </Card>
  );
}

export function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; uri: string; backupCodes: string[] }>();
  const [status, setStatus] = useState<Status>();
  const [pending, setPending] = useState(false);

  const submit = async (action: () => Promise<{ error: unknown } | void>) => {
    setPending(true);
    setStatus(undefined);
    const result = await action();
    setPending(false);
    if (result && result.error) setStatus({ tone: "error", text: errorMessage(result.error as never) });
  };

  if (setup) {
    return (
      <Card title="Set up two-step verification" description="Add Sarvix to an authenticator app, then enter the code it shows.">
        {status && <Alert tone={status.tone}>{status.text}</Alert>}
        <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
          <li>
            In your authenticator app, add an account with this setup key:
            <code className="mt-1 block break-all rounded-lg bg-surface-raised p-2 font-mono">{setup.secret}</code>
            <a href={setup.uri} className="text-primary">
              Or open it in an authenticator app on this device
            </a>
          </li>
          <li>
            Save these backup codes somewhere safe. Each works once if you lose your device.
            <ul className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-surface-raised p-2 font-mono">
              {setup.backupCodes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </li>
        </ol>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const code = String(new FormData(e.currentTarget).get("code"));
            submit(async () => {
              const result = await authClient.twoFactor.verifyTotp({ code });
              if (!result.error) {
                setSetup(undefined);
                setStatus({ tone: "success", text: "Two-step verification is on." });
                router.refresh();
              }
              return result;
            });
          }}
        >
          <Field label="6-digit code">
            <Input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required />
          </Field>
          <Button type="submit" disabled={pending} className="w-fit">
            Turn on
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <Card
      title="Two-step verification"
      description={enabled ? "On. Signing in needs a code from your authenticator app." : "Off. Add a code from an authenticator app to every sign-in."}
    >
      {status && <Alert tone={status.tone}>{status.text}</Alert>}
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("password"));
          submit(async () => {
            if (enabled) {
              const result = await authClient.twoFactor.disable({ password });
              if (!result.error) {
                setStatus({ tone: "success", text: "Two-step verification is off." });
                router.refresh();
              }
              return result;
            }
            const result = await authClient.twoFactor.enable({ password, issuer: "Sarvix Core" });
            if (result.data && result.data.method === "totp") {
              const uri = result.data.totpURI;
              setSetup({ uri, secret: new URL(uri).searchParams.get("secret") ?? "", backupCodes: result.data.backupCodes });
            }
            return result;
          });
        }}
      >
        <Field label="Confirm with your password">
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" variant={enabled ? "secondary" : "primary"} disabled={pending} className="w-fit">
          {enabled ? "Turn off" : "Set up"}
        </Button>
      </form>
    </Card>
  );
}

type SessionRow = { id: string; token: string; createdAt: Date; updatedAt: Date; userAgent?: string | null; ipAddress?: string | null };

function describeDevice(ua?: string | null) {
  if (!ua) return "Unknown device";
  if (/Dart|Flutter/i.test(ua)) return "Sarvix mobile app";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export function SessionsCard() {
  const [sessions, setSessions] = useState<SessionRow[]>();
  const [current, setCurrent] = useState<string>();
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [list, me] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
    if (list.error) return setError(errorMessage(list.error));
    setSessions(list.data as SessionRow[]);
    setCurrent(me.data?.session.token);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  return (
    <Card title="Signed-in devices" description="Sign out anywhere you no longer use.">
      {error && <Alert tone="error">{error}</Alert>}
      {!sessions ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium">
                  {describeDevice(s.userAgent)} {s.token === current && <span className="text-success">· This device</span>}
                </p>
                <p className="text-xs text-muted">
                  Last active {new Date(s.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {s.ipAddress && !/^[0:.]+$|^::1$|^127\./.test(s.ipAddress) ? ` · ${s.ipAddress}` : ""}
                </p>
              </div>
              {s.token !== current && (
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await authClient.revokeSession({ token: s.token });
                    await load();
                  }}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions && sessions.length > 1 && (
        <Button
          variant="secondary"
          className="w-fit"
          onClick={async () => {
            await authClient.revokeOtherSessions();
            await load();
          }}
        >
          Sign out of all other devices
        </Button>
      )}
    </Card>
  );
}

export function DataCard() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <Card title="Your data" description="Download a copy, or delete your account and everything in it.">
      <a href="/api/v1/me/export" download className="w-fit text-sm font-medium text-primary">
        Download my data (JSON)
      </a>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="text-muted">By module:</span>
        <a href="/api/v1/fitness/export" download className="font-medium text-primary">
          Fitness
        </a>
        <a href="/api/v1/travel/export" download className="font-medium text-primary">
          Travel
        </a>
        <a href="/api/v1/journey/export" download className="font-medium text-primary">
          My Journey
        </a>
      </p>
      {!confirming ? (
        <Button variant="secondary" className="w-fit text-danger" onClick={() => setConfirming(true)}>
          Delete account…
        </Button>
      ) : (
        <form
          className="flex flex-col gap-4 rounded-xl border border-danger/40 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
            if (data.confirm !== "DELETE") return setError('Type DELETE to confirm.');
            setPending(true);
            const { error } = await authClient.deleteUser({ password: data.password });
            setPending(false);
            if (error) return setError(errorMessage(error));
            router.replace("/?deleted=1");
            router.refresh();
          }}
        >
          <Alert tone="error">This permanently deletes your account, settings and signed-in sessions. It cannot be undone.</Alert>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Your password">
            <Input name="password" type="password" autoComplete="current-password" required />
          </Field>
          <Field label="Type DELETE to confirm">
            <Input name="confirm" required autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={pending}>
              Delete my account
            </Button>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
