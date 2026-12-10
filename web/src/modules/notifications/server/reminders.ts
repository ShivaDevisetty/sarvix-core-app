import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { managedLink } from "@/lib/managed-events";
import { occurrenceDates, type Recurrence } from "@/lib/recurrence";
import { dbToDate, inQuietHours, utcToZoned, zonedToUtc } from "@/lib/time";
import { type PushMessage, sendPush } from "./push";

/**
 * The reminder engine (docs/adr/0012). Notes, tasks and events call
 * `syncReminders` after every change; a cron trigger calls `runDueReminders`
 * every minute. Each reminder row holds only the next time it fires.
 */

export type SourceType = "note" | "task" | "event";

/** Offset used for a snoozed reminder, so it never collides with a real one. */
export const SNOOZE_OFFSET = -1;

/** All-day events remind relative to 09:00 local on their first day. */
const ALL_DAY_ANCHOR = "09:00";

type Planned = { offsetMinutes: number; occurrenceAt: Date; fireAt: Date };

type EventRow = NonNullable<Awaited<ReturnType<PrismaClient["event"]["findUnique"]>>>;

/** Start instant of an event occurring on a local date (its own time zone). */
export function occurrenceStart(event: Pick<EventRow, "allDay" | "startTime" | "timeZone">, date: string): Date {
  return zonedToUtc(date, event.allDay ? ALL_DAY_ANCHOR : (event.startTime ?? "00:00"), event.timeZone);
}

/** The next firing of an event reminder strictly after `now`. */
export function nextEventFiring(event: EventRow, offsetMinutes: number, now: Date): Planned | undefined {
  for (const date of occurrenceDates(dbToDate(event.startDate), event.recurrence as Recurrence | null)) {
    const occurrenceAt = occurrenceStart(event, date);
    const fireAt = new Date(occurrenceAt.getTime() - offsetMinutes * 60_000);
    if (fireAt > now) return { offsetMinutes, occurrenceAt, fireAt };
  }
  return undefined;
}

async function plan(db: PrismaClient, type: SourceType, id: string, now: Date): Promise<{ userId: string; items: Planned[] } | null> {
  if (type === "note") {
    const note = await db.note.findUnique({ where: { id } });
    if (!note) return null;
    const items = !note.deletedAt && note.remindAt && note.remindAt > now ? [{ offsetMinutes: 0, occurrenceAt: note.remindAt, fireAt: note.remindAt }] : [];
    return { userId: note.userId, items };
  }
  if (type === "task") {
    const task = await db.task.findUnique({ where: { id } });
    if (!task) return null;
    const active = !task.deletedAt && !task.completedAt;
    const items = active && task.remindAt && task.remindAt > now ? [{ offsetMinutes: 0, occurrenceAt: task.remindAt, fireAt: task.remindAt }] : [];
    return { userId: task.userId, items };
  }
  const event = await db.event.findUnique({ where: { id } });
  if (!event) return null;
  if (event.deletedAt) return { userId: event.userId, items: [] };
  const items = [...new Set(event.reminderMinutes)]
    .map((offset) => nextEventFiring(event, offset, now))
    .filter((p): p is Planned => p !== undefined);
  return { userId: event.userId, items };
}

/** Recomputes the reminder rows for one note, task or event. */
export async function syncReminders(db: PrismaClient, sourceType: SourceType, sourceId: string, now = new Date()) {
  const planned = await plan(db, sourceType, sourceId, now);
  if (!planned || planned.items.length === 0) {
    // Keep a pending snooze only while the source still exists and is active.
    await db.reminder.deleteMany({
      where: { sourceType, sourceId, ...(planned && (await isActive(db, sourceType, sourceId)) ? { offsetMinutes: { not: SNOOZE_OFFSET } } : {}) },
    });
    return;
  }
  const offsets = planned.items.map((p) => p.offsetMinutes);
  await db.$transaction([
    db.reminder.deleteMany({ where: { sourceType, sourceId, offsetMinutes: { notIn: [...offsets, SNOOZE_OFFSET] } } }),
    ...planned.items.map((p) =>
      db.reminder.upsert({
        where: { sourceType_sourceId_offsetMinutes: { sourceType, sourceId, offsetMinutes: p.offsetMinutes } },
        create: { userId: planned.userId, sourceType, sourceId, ...p },
        update: { occurrenceAt: p.occurrenceAt, fireAt: p.fireAt, status: "scheduled", snoozed: false },
      }),
    ),
  ]);
}

async function isActive(db: PrismaClient, type: SourceType, id: string) {
  if (type === "note") return Boolean(await db.note.findFirst({ where: { id, deletedAt: null }, select: { id: true } }));
  if (type === "task") return Boolean(await db.task.findFirst({ where: { id, deletedAt: null, completedAt: null }, select: { id: true } }));
  return Boolean(await db.event.findFirst({ where: { id, deletedAt: null }, select: { id: true } }));
}

/** Fires the same reminder again after `minutes`. */
export async function snoozeReminder(db: PrismaClient, userId: string, sourceType: SourceType, sourceId: string, minutes: number, now = new Date()) {
  const fireAt = new Date(now.getTime() + minutes * 60_000);
  await db.reminder.upsert({
    where: { sourceType_sourceId_offsetMinutes: { sourceType, sourceId, offsetMinutes: SNOOZE_OFFSET } },
    create: { userId, sourceType, sourceId, offsetMinutes: SNOOZE_OFFSET, occurrenceAt: fireAt, fireAt, snoozed: true },
    update: { fireAt, occurrenceAt: fireAt, status: "scheduled", snoozed: true },
  });
  return fireAt;
}

type Described = { title: string; body: string; link: string };

async function describe(db: PrismaClient, reminder: { sourceType: string; sourceId: string; occurrenceAt: Date; offsetMinutes: number }, locale: string, timeZone: string, hour12: boolean): Promise<Described | null> {
  const time = (instant: Date, withDay: boolean) =>
    new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", hour12, ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}) }).format(instant);
  if (reminder.sourceType === "note") {
    const note = await db.note.findFirst({ where: { id: reminder.sourceId, deletedAt: null } });
    if (!note) return null;
    const text = note.body.replace(/[#*_>`[\]]/g, "").trim();
    return { title: note.title || "Note reminder", body: text.slice(0, 140), link: `/notes/${note.id}` };
  }
  if (reminder.sourceType === "task") {
    const task = await db.task.findFirst({ where: { id: reminder.sourceId, deletedAt: null, completedAt: null } });
    if (!task) return null;
    // Date-only values and local clock times are formatted as UTC so the zone cannot shift them.
    const day = (d: string) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${d}T00:00:00Z`));
    const clock = (t: string) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12 }).format(new Date(`1970-01-01T${t}:00Z`));
    const due = task.dueDate ? `Due ${day(dbToDate(task.dueDate))}${task.dueTime ? `, ${clock(task.dueTime)}` : ""}` : "Task reminder";
    return { title: task.title, body: due, link: `/todo?task=${task.id}` };
  }
  const event = await db.event.findFirst({ where: { id: reminder.sourceId, deletedAt: null } });
  if (!event) return null;
  const when = event.allDay ? "All day" : `Starts ${time(reminder.occurrenceAt, reminder.offsetMinutes >= 720)}`;
  return {
    title: event.title,
    body: [when, event.location].filter(Boolean).join(" · "),
    link: event.sourceType && event.sourceId ? managedLink(event.sourceType, event.sourceId) : `/calendar?date=${utcToZoned(reminder.occurrenceAt, timeZone).date}&event=${event.id}`,
  };
}

export type RunResult = { fired: number; pushed: number; skipped: number };

/**
 * Claims due reminders (safe to run concurrently: rows are locked and marked
 * "firing"), creates in-app notifications, sends push outside quiet hours,
 * then moves each reminder to its next occurrence or removes it.
 */
export async function runDueReminders(
  db: PrismaClient,
  options: { now?: Date; limit?: number; push?: (db: PrismaClient, userId: string, message: PushMessage) => Promise<number> } = {},
): Promise<RunResult> {
  const now = options.now ?? new Date();
  const push = options.push ?? sendPush;
  const stale = new Date(now.getTime() - 5 * 60_000);
  const claimed = await db.$queryRaw<Array<{ id: string }>>`
    UPDATE reminders SET status = 'firing', "updatedAt" = ${now}
    WHERE id IN (
      SELECT id FROM reminders
      WHERE (status = 'scheduled' AND "fireAt" <= ${now}) OR (status = 'firing' AND "updatedAt" < ${stale})
      ORDER BY "fireAt"
      LIMIT ${options.limit ?? 200}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;

  const result: RunResult = { fired: 0, pushed: 0, skipped: 0 };
  for (const { id } of claimed) {
    const reminder = await db.reminder.findUnique({ where: { id } });
    if (!reminder) continue;
    const settings = await db.userSettings.findUnique({ where: { userId: reminder.userId } });
    const timeZone = settings?.timeZone ?? "UTC";
    const described = await describe(db, reminder, settings?.locale ?? "en-IN", timeZone, settings?.timeFormat === "12h");

    if (!described) {
      await db.reminder.delete({ where: { id } });
      result.skipped++;
      continue;
    }

    const notification = await db.notification.create({
      data: {
        userId: reminder.userId,
        kind: "reminder",
        ...described,
        sourceType: reminder.sourceType,
        sourceId: reminder.sourceId,
        reminderId: reminder.id,
      },
    });
    result.fired++;

    const quiet = inQuietHours(now, timeZone, settings?.quietHoursStart ?? null, settings?.quietHoursEnd ?? null);
    if ((settings?.pushEnabled ?? true) && !quiet) {
      result.pushed += await push(db, reminder.userId, { ...described, notificationId: notification.id });
    }

    let next: Planned | undefined;
    if (reminder.sourceType === "event" && reminder.offsetMinutes !== SNOOZE_OFFSET) {
      const event = await db.event.findUnique({ where: { id: reminder.sourceId } });
      if (event) next = nextEventFiring(event, reminder.offsetMinutes, now);
    }
    if (next) {
      await db.reminder.update({ where: { id }, data: { occurrenceAt: next.occurrenceAt, fireAt: next.fireAt, status: "scheduled", snoozed: false } });
    } else {
      await db.reminder.delete({ where: { id } });
    }
  }
  return result;
}

/** Removes items deleted more than 30 days ago and read notifications older than 90 days. */
export async function purgeExpired(db: PrismaClient, now = new Date()) {
  const deletedBefore = new Date(now.getTime() - 30 * 86_400_000);
  const readBefore = new Date(now.getTime() - 90 * 86_400_000);
  const [notes, tasks, events, notifications] = await db.$transaction([
    db.note.deleteMany({ where: { deletedAt: { lt: deletedBefore } } }),
    db.task.deleteMany({ where: { deletedAt: { lt: deletedBefore } } }),
    db.event.deleteMany({ where: { deletedAt: { lt: deletedBefore } } }),
    db.notification.deleteMany({ where: { readAt: { lt: readBefore } } }),
  ]);
  return { notes: notes.count, tasks: tasks.count, events: events.count, notifications: notifications.count };
}
