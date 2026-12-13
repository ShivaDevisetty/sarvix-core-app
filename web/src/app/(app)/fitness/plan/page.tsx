import { requireAccount } from "@/modules/auth/server/account";
import { PlanView } from "@/modules/fitness/ui/plan";

export default async function FitnessPlanPage() {
  await requireAccount();
  return <PlanView />;
}
