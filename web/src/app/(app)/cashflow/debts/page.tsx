import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { DebtsView } from "@/modules/cashflow/ui/debts";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <DebtsView />
    </Suspense>
  );
}
