import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { NAV_GROUPS } from "@/components/nav";
import { SignOutButton } from "@/modules/auth/ui/sign-out";

export const metadata = { title: "Menu · Sarvix Core" };

const ACCOUNT: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/notifications", label: "Notifications", icon: "bell" },
  { href: "/search", label: "Search", icon: "search" },
  { href: "/settings", label: "Settings", icon: "settings" },
  { href: "/settings/sync", label: "Sync and offline", icon: "cloud" },
  { href: "/settings/security", label: "Security and sessions", icon: "vault" },
];

export default function MenuPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Menu</h1>
      {NAV_GROUPS.map((group) => (
        <section key={group.label} aria-label={group.label} className="flex flex-col gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{group.label}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((m) => (
              <Link key={m.href} href={m.href} className="card flex items-center gap-3 p-4 transition-colors hover:border-border-strong">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon name={m.icon} className="size-5" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold">{m.label}</span>
                  <span className="text-xs text-muted">{m.text}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
      <section aria-label="Account" className="flex flex-col gap-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Account</h2>
        <nav aria-label="Account" className="card flex flex-col divide-y divide-border overflow-hidden">
          {ACCOUNT.map((a) => (
            <Link key={a.href} href={a.href} className="flex items-center gap-3 px-4 py-3.5 text-sm font-medium hover:bg-surface-raised">
              <Icon name={a.icon} className="size-5 text-muted" />
              <span className="mr-auto">{a.label}</span>
              <Icon name="chevronRight" className="size-4 text-muted" />
            </Link>
          ))}
          <div className="p-1">
            <SignOutButton />
          </div>
        </nav>
      </section>
    </div>
  );
}
