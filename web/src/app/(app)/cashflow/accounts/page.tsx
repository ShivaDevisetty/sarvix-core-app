import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { AccountsView } from "@/modules/cashflow/ui/accounts";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <AccountsView />
    </Suspense>
  );
}
