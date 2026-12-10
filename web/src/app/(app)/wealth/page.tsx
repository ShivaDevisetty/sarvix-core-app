import { requireAccount } from "@/modules/auth/server/account";
import { WealthView } from "@/modules/wealth/ui/wealth";

export default async function WealthPage() {
  await requireAccount();
  return <WealthView />;
}
