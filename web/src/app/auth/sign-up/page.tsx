import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUpForm } from "@/modules/auth/ui/forms";
import { registrationMode } from "@/modules/auth/server/registration";

export const metadata: Metadata = { title: "Create your account · Sarvix Core" };

export default function Page() {
  const mode = registrationMode();
  const inviteOnly = mode === "invite";
  if (mode === "closed") {
    return <p className="text-sm">Registration is currently closed.</p>;
  }
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Create your account</h1>
        <p className="text-sm text-muted">Your data stays private to your account.</p>
      </header>
      <Suspense>
        <SignUpForm inviteOnly={inviteOnly} />
      </Suspense>
    </div>
  );
}
