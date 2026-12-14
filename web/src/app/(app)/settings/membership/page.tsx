import { requireAccount } from "@/modules/auth/server/account";
import { MembershipScreen } from "@/modules/membership/ui/membership";

export const metadata = { title: "Membership · Sarvix Core" };

export default async function MembershipPage() {
  await requireAccount();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Membership</h1>
      <MembershipScreen />
    </div>
  );
}
