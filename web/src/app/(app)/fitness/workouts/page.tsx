import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { WorkoutsView } from "@/modules/fitness/ui/workouts";

export default async function FitnessWorkoutsPage() {
  await requireAccount();
  return (
    <Suspense>
      <WorkoutsView />
    </Suspense>
  );
}
