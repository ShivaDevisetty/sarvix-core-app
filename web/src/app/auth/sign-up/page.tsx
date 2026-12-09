import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignUpForm } from "@/modules/auth/ui/forms";
import { effectiveRegistrationMode } from "@/modules/auth/server/registration";
import { requireDb } from "@/server/db";

export const metadata: Metadata = { title: "Create your account · Sarvix Core" };

/** Read per request: an admin can change registration at any time. */
async function SignUp() {
  await connection();
  const mode = await effectiveRegistrationMode(requireDb());
  if (mode === "closed") return <p className="text-sm">Registration is currently closed.</p>;
  return <SignUpForm inviteOnly={mode === "invite"} />;
}

export default function Page() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Create your account</h1>
        <p className="text-sm text-muted">Your data stays private to your account.</p>
        <p className="text-sm">
          <Link href="/auth/plans?compare=1" className="text-primary">
            Compare plans
          </Link>
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <SignUp />
      </Suspense>
    </div>
  );
}
