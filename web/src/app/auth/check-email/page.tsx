import type { Metadata } from "next";
import { Suspense } from "react";
import { ResendVerification } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Check your email · Sarvix Core" };

export default function Page() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="text-sm text-muted">Confirm your address to finish creating your account.</p>
      </header>
      <Suspense>
        <ResendVerification />
      </Suspense>
    </div>
  );
}
