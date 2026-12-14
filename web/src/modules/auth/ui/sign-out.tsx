"use client";

import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui";
import { clearOfflineData, offlineEngine } from "@/lib/api-client";
import { authClient } from "../client";

/** `subtle` matches the sidebar links. */
export function SignOutButton({ subtle = false }: { subtle?: boolean }) {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      className={`w-full justify-start gap-3 pl-3 ${subtle ? "font-medium! text-muted hover:text-danger" : "text-danger"}`}
      onClick={async () => {
        const pending = (await offlineEngine()?.pending())?.length ?? 0;
        if (pending > 0 && !window.confirm(`${pending} change${pending === 1 ? " hasn't" : "s haven't"} been synced yet and will be lost. Sign out anyway?`)) return;
        await authClient.signOut();
        await clearOfflineData();
        router.replace("/auth/sign-in");
        router.refresh();
      }}
    >
      <Icon name="signOut" className="size-5" /> Sign out
    </Button>
  );
}
