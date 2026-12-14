"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import { Logo } from "./logo";
import { NAV_GROUPS } from "./nav";
import { OfflineSync } from "./offline-sync";

/** The phone tab bar; the rest is under Menu. */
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

function TopBar({ name, unread }: { name: string; unread: number }) {
  return (
    <div className="sticky top-0 z-10 border-b border-border bg-surface/90 backdrop-blur print:hidden">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 md:h-16 md:px-8">
        <Link href="/home" className="mr-auto md:hidden">
          <Logo />
        </Link>
        <Link
          href="/search"
          className="mr-auto hidden h-10 w-full max-w-sm items-center gap-2.5 rounded-lg border border-border bg-background px-3 text-sm text-muted transition-colors hover:border-border-strong md:flex"
        >
          <Icon name="search" className="size-4" /> Search everything
        </Link>
        <Link href="/search" aria-label="Search" className="rounded-lg p-2 text-muted hover:bg-surface-raised hover:text-text md:hidden">
          <Icon name="search" className="size-5" />
        </Link>
        <Link
          href="/notifications"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative rounded-lg p-2 text-muted hover:bg-surface-raised hover:text-text"
        >
          <Icon name="bell" className="size-5" />
          {unread > 0 && (
            <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-on-primary">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <Link href="/settings" aria-label="Your account and settings" className="hidden rounded-full md:block">
          <Avatar name={name} />
        </Link>
      </div>
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const initials = [parts[0], parts.length > 1 ? parts[parts.length - 1] : ""].map((p) => [...(p ?? "")][0] ?? "").join("");
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">
      {initials}
    </span>
  );
}

function SideLink({ href, label, icon, active }: { href: string; label: string; icon: IconName; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-raised hover:text-text aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary"
    >
      <Icon name={icon} className="size-5" />
      {label}
    </Link>
  );
}

export function AppShell({
  name,
  theme,
  signOut,
  children,
}: {
  name: string;
  theme: "system" | "light" | "dark";
  signOut: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const unread = useUnreadCount(pathname);
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const inMenu = !TABS.some((t) => t.href !== "/menu" && isActive(t.href));

  return (
    <div className="flex min-h-dvh">
      <ThemeSync theme={theme} />
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-border bg-surface md:flex print:hidden">
        <Link href="/home" className="flex h-16 shrink-0 items-center px-5">
          <Logo />
        </Link>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-3">
          <SideLink href="/home" label="Home" icon="home" active={isActive("/home")} />
          {NAV_GROUPS.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="flex flex-col gap-0.5">
              <p aria-hidden="true" className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {group.label}
              </p>
              {group.items.map((item) => (
                <SideLink key={item.href} href={item.href} label={item.label} icon={item.icon} active={isActive(item.href)} />
              ))}
            </div>
          ))}
        </div>
        <div className="flex shrink-0 flex-col gap-0.5 border-t border-border p-3">
          <SideLink href="/settings" label="Settings" icon="settings" active={isActive("/settings")} />
          {signOut}
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0 print:pb-0">
        <TopBar name={name} unread={unread} />
        <OfflineSync />
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-8">{children}</main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={(tab.href === "/menu" ? inMenu : isActive(tab.href)) ? "page" : undefined}
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted aria-[current=page]:font-semibold aria-[current=page]:text-primary"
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
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-sm text-muted" aria-busy="true">
      <Logo size="lg" />
      Loading…
    </div>
  );
}
