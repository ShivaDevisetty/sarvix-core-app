import { Suspense } from "react";
import { AppShell, ShellSkeleton } from "@/components/app-shell";
import { requireAccount } from "@/modules/auth/server/account";

async function SignedInShell({ children }: { children: React.ReactNode }) {
  const { user, settings } = await requireAccount();
  return (
    <AppShell name={user.name} theme={settings.theme}>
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
