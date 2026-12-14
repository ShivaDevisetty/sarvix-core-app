import { requireAccount } from "@/modules/auth/server/account";
import { SyncScreen } from "@/modules/settings/ui/sync-screen";

export const metadata = { title: "Sync and offline · Sarvix Core" };

export default async function SyncPage() {
  await requireAccount();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Sync and offline</h1>
      <SyncScreen />
    </div>
  );
}
