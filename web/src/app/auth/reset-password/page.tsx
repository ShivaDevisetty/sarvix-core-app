import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Choose a new password · Sarvix Core" };

export default function Page() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Choose a new password</h1>
        <p className="text-sm text-muted">Changing it signs you out on every device.</p>
      </header>
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
