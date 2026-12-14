import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/logo";
import { getAccount } from "@/modules/auth/server/account";
import { PendingPlan } from "@/modules/membership/ui/membership";
import { OnboardingForm } from "@/modules/settings/ui/preferences";

export const metadata = { title: "Set up Sarvix" };

async function Onboarding() {
  const account = await getAccount();
  if (!account) redirect("/auth/sign-in");
  if (account.settings.onboardingCompleted) redirect("/home");
  return (
    <>
      <PendingPlan />
      <OnboardingForm name={account.user.name} settings={account.settings} />
    </>
  );
}

export default function OnboardingPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 p-6 py-10">
      <header className="flex flex-col gap-1">
        <Logo className="mb-4" />
        <h1 className="text-2xl font-semibold tracking-tight">Let&apos;s set things up</h1>
        <p className="text-sm text-muted">These choices shape how dates, times and money appear. You can change them later in Settings.</p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Onboarding />
      </Suspense>
    </main>
  );
}
