import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { SignOutButton } from "@/modules/auth/ui/sign-out";

export const metadata = { title: "Menu · Sarvix Core" };


const READY: Array<{ name: string; href: string; icon: IconName; text: string }> = [
  { name: "To-Do", href: "/todo", icon: "todo", text: "My Day, lists and reminders" },
  { name: "Calendar", href: "/calendar", icon: "calendar", text: "Events and repeats" },
  { name: "Notifications", href: "/notifications", icon: "bell", text: "Reminders and alerts" },
  { name: "My IDs", href: "/ids", icon: "id", text: "Passports, licences and expiry reminders" },
  { name: "My Files", href: "/files", icon: "folder", text: "Documents in your own Drive or OneDrive" },
  { name: "Fitness", href: "/fitness", icon: "fitness", text: "Workouts, food, activity and health reports" },
  { name: "Travel", href: "/travel", icon: "travel", text: "Your map, trips, budgets and checklists" },
  { name: "My Journey", href: "/journey", icon: "journey", text: "Milestones, goals and the Realm" },
  { name: "Search", href: "/search", icon: "search", text: "Everything you keep in Sarvix" },
];

const MODULES = [{ name: "Wealth", phase: "Phase 4" }];

export default function MenuPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Menu</h1>
      <section aria-label="Open" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {READY.map((m) => (
          <Link key={m.href} href={m.href} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 hover:bg-surface-raised">
            <Icon name={m.icon} className="size-6 text-primary" />
            <span className="font-medium">{m.name}</span>
            <span className="text-xs text-muted">{m.text}</span>
          </Link>
        ))}
      </section>
      <h2 className="text-sm font-medium text-muted">Coming later</h2>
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
        <Link href="/settings/sync" className="p-4 hover:bg-surface-raised">
          Sync and offline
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
