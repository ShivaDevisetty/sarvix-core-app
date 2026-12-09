import Link from "next/link";
import { SignOutButton } from "@/modules/auth/ui/sign-out";

export const metadata = { title: "Menu · Sarvix Core" };

const MODULES = [
  { name: "To-Do", phase: "Phase 2" },
  { name: "Calendar", phase: "Phase 2" },
  { name: "My Files", phase: "Phase 3" },
  { name: "Wealth", phase: "Phase 4" },
  { name: "My IDs", phase: "Phase 5" },
  { name: "Fitness", phase: "Phase 6" },
  { name: "Travel", phase: "Phase 6" },
  { name: "My Journey", phase: "Phase 6" },
];

export default function MenuPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Menu</h1>
      <section aria-label="Modules" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {MODULES.map((m) => (
          <div key={m.name} className="rounded-2xl border border-border bg-surface p-4">
            <p className="font-medium">{m.name}</p>
            <p className="text-xs text-muted">{m.phase}</p>
          </div>
        ))}
      </section>
      <nav aria-label="Account" className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
        <Link href="/settings" className="p-4 hover:bg-surface-raised">
          Settings
        </Link>
        <Link href="/settings/security" className="p-4 hover:bg-surface-raised">
          Security and sessions
        </Link>
        <div className="p-2">
          <SignOutButton />
        </div>
      </nav>
    </div>
  );
}
