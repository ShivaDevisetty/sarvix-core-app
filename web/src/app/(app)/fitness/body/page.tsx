import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { BodyView } from "@/modules/fitness/ui/body";

export default async function FitnessBodyPage() {
  await requireAccount();
  return (
    <Suspense>
      <BodyView />
    </Suspense>
  );
}
