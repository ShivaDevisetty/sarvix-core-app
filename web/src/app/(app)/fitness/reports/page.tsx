import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { ReportsView } from "@/modules/fitness/ui/reports";

export default async function FitnessReportsPage() {
  await requireAccount();
  return (
    <Suspense>
      <ReportsView />
    </Suspense>
  );
}
