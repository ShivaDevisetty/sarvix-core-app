import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { CashflowOverviewView } from "@/modules/cashflow/ui/overview";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <CashflowOverviewView />
    </Suspense>
  );
}
