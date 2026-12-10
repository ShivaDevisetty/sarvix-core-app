import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { BillsView } from "@/modules/cashflow/ui/bills";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <BillsView />
    </Suspense>
  );
}
