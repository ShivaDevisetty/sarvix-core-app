import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { ActivityView } from "@/modules/fitness/ui/activity";

export default async function FitnessActivityPage() {
  await requireAccount();
  return (
    <Suspense>
      <ActivityView />
    </Suspense>
  );
}
