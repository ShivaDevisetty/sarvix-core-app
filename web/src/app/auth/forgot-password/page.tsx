import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordForm } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Reset your password · Sarvix Core" };

export default function Page() {
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        <p className="text-sm text-muted">Enter your account email and we will send you a reset link.</p>
      </header>
      <Suspense>
        <ForgotPasswordForm />
      </Suspense>
    </div>
  );
}
