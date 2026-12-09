"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Icon, type IconName } from "./icons";

const TABS: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/home", label: "Home", icon: "home" },
  { href: "/notes", label: "Notes", icon: "notes" },
  { href: "/cashflow", label: "Cashflow", icon: "cashflow" },
  { href: "/vault", label: "Vault", icon: "vault" },
  { href: "/menu", label: "Menu", icon: "menu" },
];

/** Applies the account's theme choice; "system" follows the device. */
function ThemeSync({ theme }: { theme: "system" | "light" | "dark" }) {
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);
  return null;
}

export function AppShell({
  name,
  theme,
  children,
}: {
  name: string;
  theme: "system" | "light" | "dark";
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/menu" && pathname.startsWith("/settings"));

  return (
    <div className="flex min-h-dvh">
      <ThemeSync theme={theme} />
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-border bg-surface p-4 md:flex">
        <Link href="/home" className="mb-6 px-3 text-lg font-semibold">
          Sarvix Core
        </Link>
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive(tab.href) ? "page" : undefined}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-raised aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary"
          >
            <Icon name={tab.icon} className="size-5" />
            {tab.label}
          </Link>
        ))}
        <p className="mt-auto truncate px-3 text-xs text-muted">Signed in as {name}</p>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        <main className="mx-auto w-full max-w-3xl flex-1 p-4 md:p-8">{children}</main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive(tab.href) ? "page" : undefined}
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-muted aria-[current=page]:text-primary"
          >
            <Icon name={tab.icon} className="size-5" />
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-sm text-muted" aria-busy="true">
      Loading…
    </div>
  );
}
