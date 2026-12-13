import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { InsightsView } from "@/modules/cashflow/ui/insights";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <InsightsView />
    </Suspense>
  );
}
