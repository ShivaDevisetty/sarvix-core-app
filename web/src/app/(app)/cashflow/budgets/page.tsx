import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { BudgetsView } from "@/modules/cashflow/ui/budgets";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <BudgetsView />
    </Suspense>
  );
}
