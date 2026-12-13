import { requireAccount } from "@/modules/auth/server/account";
import { FitnessSettingsView } from "@/modules/fitness/ui/settings";

export default async function FitnessSettingsPage() {
  await requireAccount();
  return <FitnessSettingsView />;
}
