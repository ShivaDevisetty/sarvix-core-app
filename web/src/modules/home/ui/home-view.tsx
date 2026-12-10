"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Alert, Chip } from "@/components/ui";
import type { HomeResponse } from "@/contract/home";
import { type DisplayPrefs, formatClock, formatInstant, plainText } from "@/lib/format";
import { utcToZoned } from "@/lib/time";
import { useLoad } from "@/modules/life/ui/kit";
import { QuickAddTask } from "./quick-add";
import { money } from "@/modules/cashflow/ui/shared";

function greeting(timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function Panel({ title, href, icon, children }: { title: string; href: string; icon: IconName; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <Icon name={icon} className="size-5 text-primary" />
        <Link href={href} className="hover:underline">
          {title}
        </Link>
      </h2>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted">{children}</p>;

/**
 * Home, loaded in the browser through the offline-aware api() so it still
 * shows the saved copy when there is no connection (docs/adr/0006).
 */
export function HomeView({ firstName, prefs, timeZone, locale }: { firstName: string; prefs: DisplayPrefs; timeZone: string; locale: string }) {
  const { data: home, error, reload } = useLoad<HomeResponse>("/api/v1/home");
  const today = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone }).format(new Date());
  const time = (iso: string) => formatClock(utcToZoned(new Date(iso), timeZone).time, prefs);

  if (!home) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">
          {greeting(timeZone)}, {firstName}
        </h1>
        {error ? <Alert tone="error">{error}</Alert> : <p className="text-sm text-muted" aria-busy="true">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">{today}</p>
        <h1 className="text-2xl font-semibold">
          {greeting(timeZone)}, {firstName}
        </h1>
      </header>

      <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
        {[
          { href: "/notes", label: "Notes", icon: "notes" as const },
          { href: "/todo", label: "To-Do", icon: "todo" as const },
          { href: "/calendar", label: "Calendar", icon: "calendar" as const },
          { href: "/search", label: "Search", icon: "search" as const },
        ].map((a) => (
          <Link key={a.href} href={a.href} className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm hover:bg-surface-raised">
            <Icon name={a.icon} className="size-4" /> {a.label}
          </Link>
        ))}
      </nav>

      {home.notifications.length > 0 && (
        <Panel title={`Reminders (${home.unreadCount} unread)`} href="/notifications" icon="bell">
          <ul className="flex flex-col gap-2">
            {home.notifications.map((n) => (
              <li key={n.id}>
                <Link href={n.link ?? "/notifications"} className="flex justify-between gap-3 text-sm hover:underline">
                  <span className="truncate font-medium">{n.title}</span>
                  <span className="shrink-0 text-xs text-muted">{formatInstant(n.createdAt, prefs)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Today's events" href={`/calendar?date=${home.today}`} icon="calendar">
          {home.events.length === 0 ? (
            <Empty>Nothing scheduled today.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {home.events.map((e) => (
                <li key={e.key}>
                  <Link href={`/calendar?date=${home.today}&event=${e.eventId}`} className="flex gap-3 text-sm hover:underline">
                    <span className="w-20 shrink-0 text-muted">{e.allDay ? "All day" : time(e.startsAt)}</span>
                    <span className="truncate">{e.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="My Day" href="/todo" icon="sun">
          {home.myDay.length === 0 ? (
            <Empty>Pick a few tasks to focus on today.</Empty>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {home.myDay.map((t) => (
                <li key={t.id} className={t.completedAt ? "text-muted line-through" : ""}>
                  <Link href={`/todo?task=${t.id}`} className="hover:underline">
                    {t.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <QuickAddTask onAdded={reload} />
        </Panel>

        <Panel title="Due today" href="/todo" icon="todo">
          {home.dueToday.length === 0 ? (
            <Empty>Nothing due today.</Empty>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {home.dueToday.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2">
                  <Link href={`/todo?task=${t.id}`} className="truncate hover:underline">
                    {t.title}
                  </Link>
                  {t.dueTime && <Chip tone={t.overdue ? "danger" : "default"}>{formatClock(t.dueTime, prefs)}</Chip>}
                </li>
              ))}
            </ul>
          )}
          {home.overdueCount > 0 && (
            <p className="text-sm text-danger">
              {home.overdueCount} overdue task{home.overdueCount === 1 ? "" : "s"}. <Link href="/todo" className="underline">Review</Link>
            </p>
          )}
        </Panel>

        {home.fitness && (
          <Panel title="Fitness today" href="/fitness" icon="fitness">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Steps</dt>
                <dd className="text-lg font-semibold tabular-nums">{home.fitness.steps?.toLocaleString() ?? "—"}</dd>
                <dd className="text-xs text-muted">of {home.fitness.stepGoal.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Calories</dt>
                <dd className="text-lg font-semibold tabular-nums">{Math.round(home.fitness.kcal).toLocaleString()}</dd>
                <dd className="text-xs text-muted">of {Math.round(home.fitness.kcalTarget).toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Workout</dt>
                <dd className="font-semibold">
                  {home.fitness.workout ? (
                    <Link className="hover:underline" href={`/fitness/workouts?session=${home.fitness.workout.id}`}>
                      {home.fitness.workout.name}
                    </Link>
                  ) : (
                    "Rest day"
                  )}
                </dd>
                {home.fitness.workout && <dd className="text-xs text-muted capitalize">{home.fitness.workout.status.replace("_", " ")}</dd>}
              </div>
            </dl>
          </Panel>
        )}

        {home.cashflow && (
          <Panel title="Money this month" href="/cashflow" icon="cashflow">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Spent</dt>
                <dd className="text-lg font-semibold tabular-nums">{home.cashflow.privacyMode ? "•••••" : money(home.cashflow.spentMinor, home.cashflow.currency)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Safe to spend</dt>
                <dd className="text-lg font-semibold tabular-nums">{home.cashflow.privacyMode ? "•••••" : money(home.cashflow.safeMinor, home.cashflow.currency)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Bills due</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  <Link className="hover:underline" href="/cashflow/bills">{home.cashflow.billsDue}</Link>
                </dd>
                {home.cashflow.overdueBills > 0 && <dd className="text-xs text-danger">{home.cashflow.overdueBills} overdue</dd>}
              </div>
            </dl>
          </Panel>
        )}

        <Panel title="Pinned notes" href="/notes" icon="pin">
          {home.pinnedNotes.length === 0 ? (
            <Empty>Pin a note to keep it here.</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {home.pinnedNotes.map((n) => (
                <li key={n.id}>
                  <Link href={`/notes/${n.id}`} className="block hover:underline">
                    <span className="font-medium">{n.title || "Untitled"}</span>
                    {n.body && <span className="block truncate text-muted">{plainText(n.body)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
