import type { Metadata } from "next";
import { Suspense } from "react";
import { ResendVerification } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Check your email · Sarvix Core" };

export default function Page() {
  return (
    <div className="card flex flex-col gap-6 p-6 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="text-sm text-muted">Confirm your address to finish creating your account.</p>
      </header>
      <Suspense>
        <ResendVerification />
      </Suspense>
    </div>
  );
}
