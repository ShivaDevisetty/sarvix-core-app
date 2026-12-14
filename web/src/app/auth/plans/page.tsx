import type { Metadata } from "next";
import { PlanPreview } from "@/modules/membership/ui/membership";

export const metadata: Metadata = { title: "Plans · Sarvix Core" };

export default function Page() {
  return (
    <div data-wide className="card flex flex-col gap-6 p-6 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Choose how to start</h1>
        <p className="text-sm text-muted">Free includes everything in Sarvix Core today. You can change plans later in Settings.</p>
      </header>
      <PlanPreview />
    </div>
  );
}
