"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { clearOfflineData, offlineEngine } from "@/lib/api-client";
import { authClient } from "../client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      className="w-full justify-start text-danger"
      onClick={async () => {
        const pending = (await offlineEngine()?.pending())?.length ?? 0;
        if (pending > 0 && !window.confirm(`${pending} change${pending === 1 ? " hasn't" : "s haven't"} been synced yet and will be lost. Sign out anyway?`)) return;
        await authClient.signOut();
        await clearOfflineData();
        router.replace("/auth/sign-in");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
