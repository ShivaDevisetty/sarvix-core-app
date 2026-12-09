import Link from "next/link";
import { requireAccount } from "@/modules/auth/server/account";

export const metadata = { title: "Home · Sarvix Core" };

function greeting(timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export default async function HomePage() {
  const { user, settings } = await requireAccount();
  const today = new Intl.DateTimeFormat(settings.locale, { dateStyle: "full", timeZone: settings.timeZone }).format(new Date());

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">{today}</p>
        <h1 className="text-2xl font-semibold">
          {greeting(settings.timeZone)}, {user.name.split(" ")[0]}
        </h1>
      </header>
      <section className="grid gap-3 sm:grid-cols-2">
        {[
          { href: "/notes", title: "Notes", text: "Coming in Phase 2" },
          { href: "/cashflow", title: "Cashflow", text: "Coming in Phase 4" },
          { href: "/vault", title: "Vault", text: "Coming in Phase 5" },
          { href: "/settings", title: "Settings", text: "Region, appearance and security" },
        ].map((card) => (
          <Link key={card.href} href={card.href} className="rounded-2xl border border-border bg-surface p-4 hover:bg-surface-raised">
            <p className="font-medium">{card.title}</p>
            <p className="text-sm text-muted">{card.text}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
