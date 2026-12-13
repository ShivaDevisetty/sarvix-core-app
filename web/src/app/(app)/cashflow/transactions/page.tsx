import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { TransactionsView } from "@/modules/cashflow/ui/transactions";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <TransactionsView />
    </Suspense>
  );
}
