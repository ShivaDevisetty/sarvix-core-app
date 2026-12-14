"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { authClient, errorMessage } from "../client";

const MIN_PASSWORD = 10;

function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<string | void>) {
    setPending(true);
    setError("");
    try {
      const message = await action();
      if (message) setError(message);
    } catch {
      setError("Couldn't reach Sarvix. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run };
}

const values = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

/** Only same-site relative paths are followed after sign-in. */
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/home";
}

export function SignInForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { pending, error, run } = useSubmit();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const { email, password } = values(e);
        run(async () => {
          const { data, error } = await authClient.signIn.email({ email, password, callbackURL: "/onboarding" });
          if (error) return errorMessage(error);
          if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
            router.push("/auth/two-factor");
            return;
          }
          router.replace(next);
          router.refresh();
        });
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Email">
        <Input name="email" type="email" autoComplete="email" required autoFocus />
      </Field>
      <Field label="Password">
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Link href="/auth/forgot-password" className="w-fit text-sm text-primary">
        Forgot password?
      </Link>
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-sm text-muted">
        New to Sarvix?{" "}
        <Link href="/auth/sign-up" className="text-primary">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm({ inviteOnly }: { inviteOnly: boolean }) {
  const router = useRouter();
  const invite = useSearchParams().get("invite") ?? "";
  const { pending, error, run } = useSubmit();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const { name, email, password, confirm, inviteCode } = values(e);
        run(async () => {
          if (password !== confirm) return "The passwords don't match.";
          const { error } = await authClient.signUp.email({
            name,
            email,
            password,
            callbackURL: "/onboarding",
            ...(inviteCode ? { inviteCode } : {}),
          } as Parameters<typeof authClient.signUp.email>[0]);
          if (error) return errorMessage(error);
          router.push(`/auth/check-email?email=${encodeURIComponent(email)}`);
        });
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Your name">
        <Input name="name" autoComplete="name" required maxLength={80} autoFocus />
      </Field>
      <Field label="Email">
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" hint={`At least ${MIN_PASSWORD} characters. A short phrase works well.`}>
        <Input name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={128} />
      </Field>
      <Field label="Confirm password">
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} />
      </Field>
      {inviteOnly && (
        <Field label="Invitation code">
          <Input name="inviteCode" defaultValue={invite} required autoCapitalize="characters" />
        </Field>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/auth/sign-in" className="text-primary">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function ResendVerification() {
  const email = useSearchParams().get("email") ?? "";
  const [sent, setSent] = useState(false);
  const { pending, error, run } = useSubmit();
  if (!email) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        We sent a confirmation link to <strong>{email}</strong>. It expires in 1 hour.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {sent && <Alert tone="success">A new link is on its way.</Alert>}
      <Button
        variant="secondary"
        disabled={pending || sent}
        onClick={() =>
          run(async () => {
            const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/onboarding" });
            if (error) return errorMessage(error);
            setSent(true);
          })
        }
      >
        Send the link again
      </Button>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState("");
  const { pending, error, run } = useSubmit();
  if (sentTo) {
    return (
      <Alert tone="success">
        If an account exists for {sentTo}, a reset link is on its way. It expires in 1 hour.
      </Alert>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const { email } = values(e);
        run(async () => {
          const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/auth/reset-password" });
          if (error) return errorMessage(error);
          setSentTo(email);
        });
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Email">
        <Input name="email" type="email" autoComplete="email" required autoFocus />
      </Field>
      <Button type="submit" disabled={pending}>
        Send reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const [done, setDone] = useState(false);
  const { pending, error, run } = useSubmit();

  if (!token || params.get("error")) {
    return (
      <Alert tone="error">
        This reset link has expired or was already used.{" "}
        <Link href="/auth/forgot-password" className="font-medium text-primary hover:underline">
          Request a new one
        </Link>
        .
      </Alert>
    );
  }
  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">Your password is changed and you are signed out of every device.</Alert>
        <Link href="/auth/sign-in" className="text-primary">
          Sign in with your new password
        </Link>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const { password, confirm } = values(e);
        run(async () => {
          if (password !== confirm) return "The passwords don't match.";
          const { error } = await authClient.resetPassword({ newPassword: password, token });
          if (error) return errorMessage(error);
          setDone(true);
        });
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}>
        <Input name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} autoFocus />
      </Field>
      <Field label="Confirm new password">
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} />
      </Field>
      <Button type="submit" disabled={pending}>
        Change password
      </Button>
    </form>
  );
}

export function TwoFactorForm() {
  const router = useRouter();
  const [useBackup, setUseBackup] = useState(false);
  const { pending, error, run } = useSubmit();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const { code, trust } = values(e);
        run(async () => {
          const trustDevice = trust === "on";
          const { error } = useBackup
            ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
            : await authClient.twoFactor.verifyTotp({ code, trustDevice });
          if (error) return errorMessage(error);
          router.replace("/home");
          router.refresh();
        });
      }}
    >
      {error && <Alert tone="error">{error}</Alert>}
      <Field label={useBackup ? "Backup code" : "6-digit code from your authenticator app"}>
        <Input
          key={String(useBackup)}
          name="code"
          required
          autoFocus
          autoComplete="one-time-code"
          inputMode={useBackup ? "text" : "numeric"}
          pattern={useBackup ? undefined : "[0-9]{6}"}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="trust" /> Trust this device for 30 days
      </label>
      <Button type="submit" disabled={pending}>
        Verify
      </Button>
      <button type="button" className="text-sm text-primary" onClick={() => setUseBackup(!useBackup)}>
        {useBackup ? "Use authenticator code" : "Use a backup code instead"}
      </button>
    </form>
  );
}
