import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInForm } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Sign in · Sarvix Core" };

export default function Page() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="text-sm text-muted">Welcome back.</p>
      </header>
      <Suspense>
        <SignInForm />
      </Suspense>
    </div>
  );
}
