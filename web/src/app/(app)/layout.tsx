import { Suspense } from "react";
import { AppShell, ShellSkeleton } from "@/components/app-shell";
import { requireAccount } from "@/modules/auth/server/account";
import { SignOutButton } from "@/modules/auth/ui/sign-out";

async function SignedInShell({ children }: { children: React.ReactNode }) {
  const { user, settings } = await requireAccount();
  return (
    <AppShell name={user.name} theme={settings.theme} signOut={<SignOutButton subtle />}>
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}
