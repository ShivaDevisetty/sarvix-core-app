import { Suspense } from "react";
import { requireAccount } from "@/modules/auth/server/account";
import { JourneyApp } from "@/modules/journey/ui/journey-app";

export const metadata = { title: "My Journey · Sarvix Core" };

export default async function JourneyPage() {
  await requireAccount();
  return (
    <div className="flex flex-col gap-5">
      <Suspense>
        <JourneyApp />
      </Suspense>
    </div>
  );
}
