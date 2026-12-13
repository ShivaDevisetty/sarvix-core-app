import { requireAccount } from "@/modules/auth/server/account";
import { TravelOverviewView } from "@/modules/travel/ui/overview";

export default async function TravelPage() {
  await requireAccount();
  return <TravelOverviewView />;
}
