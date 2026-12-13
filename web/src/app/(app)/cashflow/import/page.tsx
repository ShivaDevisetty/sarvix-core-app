import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { ImportView } from "@/modules/cashflow/ui/import";

export default async function Page() {
  await requireAccount();
  return (
    <Suspense>
      <ImportView />
    </Suspense>
  );
}
