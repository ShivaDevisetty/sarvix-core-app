"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import { OfflineSync } from "./offline-sync";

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

/** Unread notification count, refreshed every minute and on focus. */
function useUnreadCount(pathname: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/v1/notifications?unread=true&limit=1", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => alive && body && setCount(body.unreadCount))
        .catch(() => undefined);
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener("focus", load);
    window.addEventListener("sarvix:notifications", load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener("sarvix:notifications", load);
    };
  }, [pathname]);
  return count;
}

function TopBar({ unread }: { unread: number }) {
  return (
    <div className="sticky top-0 z-10 flex items-center justify-end gap-1 border-b border-border bg-background/90 px-4 py-2 backdrop-blur md:px-8">
      <Link href="/home" className="mr-auto font-semibold md:hidden">
        Sarvix Core
      </Link>
      <Link href="/search" aria-label="Search" className="rounded-lg p-2 hover:bg-surface-raised">
        <Icon name="search" className="size-5" />
      </Link>
      <Link
        href="/notifications"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-lg p-2 hover:bg-surface-raised"
      >
        <Icon name="bell" className="size-5" />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </div>
  );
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
  const unread = useUnreadCount(pathname);
  const inMenu = ["/settings", "/todo", "/calendar", "/notifications", "/search"].some((p) => pathname.startsWith(p));
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/menu" && inMenu);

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
        <TopBar unread={unread} />
        <OfflineSync />
        <main className="mx-auto w-full max-w-5xl flex-1 p-4 md:p-8">{children}</main>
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
