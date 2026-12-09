import Link from "next/link";
import { requireAccount } from "@/modules/auth/server/account";
import { PreferencesForm } from "@/modules/settings/ui/preferences";

export const metadata = { title: "Settings · Sarvix Core" };

export default async function SettingsPage() {
  const { user, settings } = await requireAccount();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <PreferencesForm name={user.name} settings={settings} />
      <Link href="/settings/membership" className="rounded-2xl border border-border bg-surface p-5 hover:bg-surface-raised">
        <p className="font-semibold">Membership</p>
        <p className="text-sm text-muted">Your plan, what it includes and usage.</p>
      </Link>
      <Link href="/settings/sync" className="rounded-2xl border border-border bg-surface p-5 hover:bg-surface-raised">
        <p className="font-semibold">Sync and offline</p>
        <p className="text-sm text-muted">Waiting changes, conflicts, data saved in this browser and Vault offline.</p>
      </Link>
      <Link href="/settings/security" className="rounded-2xl border border-border bg-surface p-5 hover:bg-surface-raised">
        <p className="font-semibold">Security and data</p>
        <p className="text-sm text-muted">Password, two-step verification, signed-in devices, export and account deletion.</p>
      </Link>
    </div>
  );
}
