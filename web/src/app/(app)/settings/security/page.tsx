import Link from "next/link";
import { requireAccount } from "@/modules/auth/server/account";
import { ChangePasswordCard, DataCard, SessionsCard, TwoFactorCard } from "@/modules/auth/ui/security";

export const metadata = { title: "Security · Sarvix Core" };

export default async function SecurityPage() {
  const { user } = await requireAccount();
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href="/settings" className="text-sm text-primary">
          ← Settings
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Security and data</h1>
        <p className="text-sm text-muted">{user.email}</p>
      </header>
      <ChangePasswordCard />
      <TwoFactorCard enabled={user.twoFactorEnabled} />
      <SessionsCard />
      <DataCard />
    </div>
  );
}
