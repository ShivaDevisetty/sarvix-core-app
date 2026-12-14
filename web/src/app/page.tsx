import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { Logo } from "@/components/logo";
import { NAV_GROUPS } from "@/components/nav";

const PROMISES: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: "vault", title: "Private by design", text: "Vault secrets and ID numbers are encrypted on your device before they are saved." },
  { icon: "folder", title: "Your files stay yours", text: "Documents live in your own Google Drive or OneDrive, not on our servers." },
  { icon: "cloud", title: "Works offline", text: "Keep adding and editing without a connection. Changes sync when you are back." },
];

const primary = "inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary shadow-sm transition hover:brightness-110";
const secondary = "inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-5 text-sm font-semibold shadow-sm transition hover:bg-surface-raised";

export default function Welcome() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 md:px-8">
          <Logo />
          <Link href="/auth/sign-in" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-surface-raised">
            Sign in
          </Link>
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        <section className="border-b border-border bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-6 px-5 py-16 text-center md:px-8 md:py-24">
            <h1 className="max-w-3xl text-balance text-4xl font-semibold tracking-tight md:text-5xl md:leading-[1.1]">Your life admin, in one private place.</h1>
            <p className="max-w-xl text-pretty text-muted md:text-lg">Money, plans, notes, documents and goals, organised around you. Your data belongs to your account only.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/auth/plans" className={primary}>
                Create an account
              </Link>
              <Link href="/auth/sign-in" className={secondary}>
                Sign in
              </Link>
            </div>
          </div>
        </section>
        <section aria-labelledby="inside" className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-14 md:px-8">
          <h2 id="inside" className="text-xl font-semibold tracking-tight">
            Everything in one app
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="card flex flex-col gap-4 p-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{group.label}</h3>
                <ul className="flex flex-col gap-4">
                  {group.items.map((m) => (
                    <li key={m.href} className="flex gap-3">
                      <Icon name={m.icon} className="mt-0.5 size-5 shrink-0 text-primary" />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-semibold">{m.label}</span>
                        <span className="text-xs text-muted">{m.text}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <ul className="mt-4 grid gap-6 border-t border-border pt-8 md:grid-cols-3">
            {PROMISES.map((p) => (
              <li key={p.title} className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Icon name={p.icon} className="size-5 text-primary" /> {p.title}
                </span>
                <span className="text-sm text-muted">{p.text}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
