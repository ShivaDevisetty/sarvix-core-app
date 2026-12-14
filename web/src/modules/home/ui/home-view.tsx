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

function Panel({ title, href, icon, action = "View", children }: { title: string; href: string; icon: IconName; action?: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-5">
      <header className="flex items-center gap-2.5">
        <Icon name={icon} className="size-5 text-primary" />
        <h2 className="mr-auto text-sm font-semibold">{title}</h2>
        <Link href={href} aria-label={`${action}: ${title}`} className="text-xs font-semibold text-primary hover:underline">
          {action}
        </Link>
      </header>
      {children}
    </section>
  );
}

/** One headline figure in the row at the top of Home. */
function Kpi({ label, value, sub, alert, href }: { label: string; value: ReactNode; sub?: string; alert?: boolean; href: string }) {
  return (
    <Link href={href} className="card flex flex-col gap-1.5 p-4 transition-colors hover:border-border-strong md:p-5">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="truncate text-xl font-semibold tracking-tight tabular-nums md:text-2xl">{value}</span>
      {sub && <span className={`text-xs ${alert ? "font-medium text-danger" : "text-muted"}`}>{sub}</span>}
    </Link>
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
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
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
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          {greeting(timeZone)}, {firstName}
        </h1>
      </header>

      <section aria-label="At a glance" className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        {home.cashflow && (
          <>
            <Kpi label="Spent this month" href="/cashflow" value={home.cashflow.privacyMode ? "•••••" : money(home.cashflow.spentMinor, home.cashflow.currency)} />
            <Kpi label="Safe to spend" href="/cashflow" value={home.cashflow.privacyMode ? "•••••" : money(home.cashflow.safeMinor, home.cashflow.currency)} />
            <Kpi
              label="Bills due"
              href="/cashflow/bills"
              value={home.cashflow.billsDue}
              sub={home.cashflow.overdueBills > 0 ? `${home.cashflow.overdueBills} overdue` : undefined}
              alert
            />
          </>
        )}
        <Kpi label="Tasks due today" href="/todo" value={home.dueToday.length} sub={home.overdueCount > 0 ? `${home.overdueCount} overdue` : undefined} alert />
        {!home.cashflow && <Kpi label="Events today" href={`/calendar?date=${home.today}`} value={home.events.length} />}
      </section>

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

      <div className="grid gap-4 lg:grid-cols-2">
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
              {home.overdueCount} overdue task{home.overdueCount === 1 ? "" : "s"}. <Link href="/todo" className="font-medium text-primary hover:underline">Review</Link>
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
