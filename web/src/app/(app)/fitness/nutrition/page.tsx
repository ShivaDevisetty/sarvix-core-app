import { requireAccount } from "@/modules/auth/server/account";
import { NutritionView } from "@/modules/fitness/ui/nutrition";

export default async function FitnessNutritionPage() {
  await requireAccount();
  return <NutritionView />;
}
