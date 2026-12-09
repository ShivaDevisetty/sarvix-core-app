import { requireAccount } from "@/modules/auth/server/account";
import { InsightsView } from "@/modules/fitness/ui/insights";

export default async function FitnessInsightsPage() {
  await requireAccount();
  return <InsightsView />;
}
