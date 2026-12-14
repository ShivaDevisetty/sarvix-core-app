import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordForm } from "@/modules/auth/ui/forms";

export const metadata: Metadata = { title: "Reset your password · Sarvix Core" };

export default function Page() {
  return (
    <div className="card flex flex-col gap-6 p-6 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
        <p className="text-sm text-muted">Enter your account email and we will send you a reset link.</p>
      </header>
      <Suspense>
        <ForgotPasswordForm />
      </Suspense>
    </div>
  );
}
