import { requireAccount } from "@/modules/auth/server/account";
import { FitnessOverviewView } from "@/modules/fitness/ui/overview";

export default async function FitnessPage() {
  await requireAccount();
  return <FitnessOverviewView />;
}
