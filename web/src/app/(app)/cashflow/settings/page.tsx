import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { CashflowSettingsView } from "@/modules/cashflow/ui/settings";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <CashflowSettingsView />
    </Suspense>
  );
}
