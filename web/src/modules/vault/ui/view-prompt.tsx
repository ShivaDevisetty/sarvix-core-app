"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Alert, Button, Dialog, Field, Input } from "@/components/ui";
import { ApiCallError, messageOf } from "@/lib/api-client";

/**
 * Asks for the view password before every reveal, copy, history view,
 * attachment open or secret change (spec: Separate view password). The
 * password goes to the caller's operation and is not kept.
 */
type Ask = <T>(reason: string, run: (viewPassword: string) => Promise<T>) => Promise<T | undefined>;

const Ctx = createContext<Ask | null>(null);

export function useViewPassword(): Ask {
  const ask = useContext(Ctx);
  if (!ask) throw new Error("useViewPassword needs a ViewPromptProvider");
  return ask;
}

type Pending = { reason: string; run: (pw: string) => Promise<unknown>; resolve: (v: unknown) => void };

export function ViewPromptProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = useCallback<Ask>(
    (reason, run) =>
      new Promise((resolve) => {
        setError(undefined);
        setPassword("");
        setPending({ reason, run, resolve: resolve as (v: unknown) => void });
        setTimeout(() => inputRef.current?.focus(), 50);
      }),
    [],
  );

  const close = (value?: unknown) => {
    pending?.resolve(value);
    setPending(null);
    setPassword("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending || !password) return;
    setBusy(true);
    setError(undefined);
    try {
      const value = await pending.run(password);
      close(value);
    } catch (err) {
      setError(err instanceof ApiCallError && err.code === "wrong_view_password" ? "That is not your view password." : messageOf(err));
      setPassword("");
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Ctx.Provider value={ask}>
      {children}
      <Dialog open={pending !== null} title="View password" onClose={() => !busy && close(undefined)}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-muted">{pending?.reason}</p>
          <Field label="View password" hint="The second password, separate from the one that unlocks the Vault.">
            <Input ref={inputRef} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => close(undefined)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !password}>
              {busy ? "Checking…" : "Continue"}
            </Button>
          </div>
        </form>
      </Dialog>
    </Ctx.Provider>
  );
}
