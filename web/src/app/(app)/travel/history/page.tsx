import { requireAccount } from "@/modules/auth/server/account";
import { TravelHistoryView } from "@/modules/travel/ui/history";

export default async function TravelHistoryPage() {
  await requireAccount();
  return <TravelHistoryView />;
}
