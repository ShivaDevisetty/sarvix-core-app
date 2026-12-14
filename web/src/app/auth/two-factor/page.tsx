import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorForm } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Two-step verification · Sarvix Core" };

export default function Page() {
  return (
    <div className="card flex flex-col gap-6 p-6 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Two-step verification</h1>
        <p className="text-sm text-muted">Enter the code from your authenticator app.</p>
      </header>
      <Suspense>
        <TwoFactorForm />
      </Suspense>
    </div>
  );
}
