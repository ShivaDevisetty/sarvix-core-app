import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { CalendarSchema, Event, EventInput, Occurrence } from "@/contract/calendar";
import type { LocalDate } from "@/lib/time";
import { MODULE_NAMES, managedBy, type ManagedSource } from "@/lib/managed-events";
import { lastOccurrence, occurrencesBetween, type Recurrence } from "@/lib/recurrence";
import { addDays, dateToDb, dbToDate, daysBetween, utcToZoned, zonedToUtc } from "@/lib/time";
import { syncReminders } from "@/modules/notifications/server/reminders";
import { loadSettings } from "@/modules/settings/server/settings";
import { HttpError, notFound } from "@/server/api";
import { checkVersion } from "@/server/sync";

type CalendarRow = NonNullable<Awaited<ReturnType<PrismaClient["calendar"]["findUnique"]>>>;
type EventRow = NonNullable<Awaited<ReturnType<PrismaClient["event"]["findUnique"]>>>;

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

// --- Calendars --------------------------------------------------------------

const toCalendar = (row: CalendarRow): CalendarSchema => ({
  id: row.id,
  name: row.name,
  color: row.color as CalendarSchema["color"],
  isDefault: row.isDefault,
  visible: row.visible,
});

/** Every account has a default "Personal" calendar, created on first use. */
export async function ensureDefaultCalendar(db: PrismaClient, userId: string) {
  const existing = await db.calendar.findFirst({ where: { userId, isDefault: true } });
  if (existing) return existing;
  // Parallel first requests (calendar list and events) must not create two defaults.
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"default-calendar:" + userId}))`;
    const again = await tx.calendar.findFirst({ where: { userId, isDefault: true } });
    return again ?? tx.calendar.create({ data: { userId, name: "Personal", color: "blue", isDefault: true } });
  });
}

export async function listCalendars(db: PrismaClient, userId: string) {
  await ensureDefaultCalendar(db, userId);
  const rows = await db.calendar.findMany({ where: { userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  return { calendars: rows.map(toCalendar) };
}

async function ownCalendar(db: PrismaClient, userId: string, id: string) {
  const row = await db.calendar.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Calendar");
  return row;
}

export async function createCalendar(db: PrismaClient, userId: string, input: { name?: string; color?: string; visible?: boolean }) {
  if (!input.name) throw new HttpError(400, "validation_failed", "name: Required");
  if ((await db.calendar.count({ where: { userId } })) >= 20) throw new HttpError(400, "too_many_calendars", "You can have up to 20 calendars");
  return toCalendar(await db.calendar.create({ data: { userId, name: input.name, color: input.color ?? "green", visible: input.visible ?? true } }));
}

export async function updateCalendar(db: PrismaClient, userId: string, id: string, input: { name?: string; color?: string; visible?: boolean }) {
  await ownCalendar(db, userId, id);
  return toCalendar(await db.calendar.update({ where: { id }, data: input }));
}

export async function deleteCalendar(db: PrismaClient, userId: string, id: string) {
  const row = await ownCalendar(db, userId, id);
  if (row.isDefault) throw new HttpError(400, "default_calendar", "The default calendar cannot be deleted");
  const events = await db.event.findMany({ where: { calendarId: id }, select: { id: true } });
  await db.calendar.delete({ where: { id } });
  await db.reminder.deleteMany({ where: { sourceType: "event", sourceId: { in: events.map((e) => e.id) } } });
}

// --- Events -----------------------------------------------------------------

export function toEvent(row: EventRow): Event {
  return {
    id: row.id,
    calendarId: row.calendarId,
    title: row.title,
    description: row.description,
    location: row.location,
    color: row.color as Event["color"],
    allDay: row.allDay,
    timeZone: row.timeZone,
    startDate: dbToDate(row.startDate),
    startTime: row.startTime,
    endDate: dbToDate(row.endDate),
    endTime: row.endTime,
    recurrence: (row.recurrence as Event["recurrence"]) ?? null,
    reminderMinutes: row.reminderMinutes,
    managedBy: managedBy(row.sourceType),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Validates an event and works out its stored columns. */
function resolve(input: EventInput, defaultZone: string) {
  const timeZone = input.timeZone ?? defaultZone;
  if (!isTimeZone(timeZone)) throw new HttpError(400, "validation_failed", "timeZone: Unknown time zone");
  if (input.endDate < input.startDate) throw new HttpError(400, "invalid_range", "The event ends before it starts");

  let startsAt: Date;
  let endsAt: Date;
  if (input.allDay) {
    startsAt = dateToDb(input.startDate);
    endsAt = dateToDb(addDays(input.endDate, 1));
  } else {
    if (!input.startTime || !input.endTime) throw new HttpError(400, "validation_failed", "startTime and endTime are required unless allDay");
    startsAt = zonedToUtc(input.startDate, input.startTime, timeZone);
    endsAt = zonedToUtc(input.endDate, input.endTime, timeZone);
    if (endsAt < startsAt) throw new HttpError(400, "invalid_range", "The event ends before it starts");
  }
  const rule = input.recurrence ?? null;
  if (rule?.until && rule.until < input.startDate) throw new HttpError(400, "invalid_recurrence", "The repeat ends before the event starts");
  const last = lastOccurrence(input.startDate, rule);

  return {
    title: input.title,
    description: input.description ?? "",
    location: input.location || null,
    color: input.color ?? null,
    allDay: input.allDay,
    timeZone,
    startDate: dateToDb(input.startDate),
    startTime: input.allDay ? null : input.startTime!,
    endDate: dateToDb(input.endDate),
    endTime: input.allDay ? null : input.endTime!,
    startsAt,
    endsAt,
    recurrence: rule ?? Prisma.DbNull,
    recurrenceEnd: last ? dateToDb(last) : null,
    reminderMinutes: [...new Set(input.reminderMinutes ?? [])].sort((a, b) => a - b),
  };
}

async function ownEvent(db: PrismaClient, userId: string, id: string) {
  const row = await db.event.findFirst({ where: { id, userId } });
  if (!row) throw notFound("Event");
  return row;
}

/** Managed events are changed only by the module that owns them. */
async function editableEvent(db: PrismaClient, userId: string, id: string) {
  const row = await ownEvent(db, userId, id);
  if (row.sourceType) {
    const owner = MODULE_NAMES[managedBy(row.sourceType) ?? "vault"].owner;
    throw new HttpError(409, "managed_event", `This event is kept up to date by ${owner}; change it there`);
  }
  return row;
}

// --- Managed events (Vault reviews, My IDs expiry) -----------------------------

/**
 * Keeps the single all-day Calendar event for a source in step with its
 * date: creates, moves or removes it. Titles must stay generic (no names,
 * numbers or account details). Reminders fire at 09:00 local, `reminderDays`
 * days before.
 */
export async function syncManagedEvent(
  db: PrismaClient,
  userId: string,
  source: { type: ManagedSource; id: string },
  event: { title: string; date: LocalDate; endDate?: LocalDate; reminderDays: number[]; color?: Event["color"] } | null,
) {
  const where = { sourceType_sourceId: { sourceType: source.type, sourceId: source.id } };
  const current = await db.event.findUnique({ where });
  if (!event) {
    if (current) {
      await db.event.delete({ where: { id: current.id } });
      await syncReminders(db, "event", current.id);
    }
    return;
  }
  const settings = await loadSettings(db, userId);
  const calendar = await ensureDefaultCalendar(db, userId);
  const data = {
    title: event.title,
    description: "",
    location: null,
    color: event.color ?? null,
    allDay: true,
    timeZone: current?.timeZone ?? settings.timeZone,
    startDate: dateToDb(event.date),
    startTime: null,
    endDate: dateToDb(event.endDate ?? event.date),
    endTime: null,
    startsAt: dateToDb(event.date),
    endsAt: dateToDb(addDays(event.endDate ?? event.date, 1)),
    recurrence: Prisma.DbNull,
    recurrenceEnd: dateToDb(event.date),
    reminderMinutes: [...new Set(event.reminderDays)].map((d) => d * 1440).sort((a, b) => a - b),
    deletedAt: null,
  };
  const row = current
    ? await db.event.update({ where: { id: current.id }, data })
    : await db.event.create({ data: { userId, calendarId: calendar.id, sourceType: source.type, sourceId: source.id, ...data } });
  await syncReminders(db, "event", row.id);
}

export async function getEvent(db: PrismaClient, userId: string, id: string) {
  return toEvent(await ownEvent(db, userId, id));
}

async function calendarFor(db: PrismaClient, userId: string, calendarId: string | undefined) {
  return calendarId ? ownCalendar(db, userId, calendarId) : ensureDefaultCalendar(db, userId);
}

export async function createEvent(db: PrismaClient, userId: string, input: EventInput, id?: string) {
  const settings = await loadSettings(db, userId);
  const calendar = await calendarFor(db, userId, input.calendarId);
  const row = await db.event.create({ data: { ...(id ? { id } : {}), userId, calendarId: calendar.id, ...resolve(input, settings.timeZone) } });
  await syncReminders(db, "event", row.id);
  return toEvent(row);
}

/** Replaces an event (all occurrences when it repeats). */
export async function replaceEvent(db: PrismaClient, userId: string, id: string, input: EventInput) {
  const current = await editableEvent(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) throw new HttpError(409, "deleted", "Restore the event before editing it");
  const calendar = await calendarFor(db, userId, input.calendarId ?? current.calendarId);
  const row = await db.event.update({ where: { id }, data: { calendarId: calendar.id, ...resolve(input, current.timeZone) } });
  await syncReminders(db, "event", id);
  return toEvent(row);
}

export async function deleteEvent(db: PrismaClient, userId: string, id: string) {
  const current = await editableEvent(db, userId, id);
  checkVersion(current);
  if (current.deletedAt) await db.event.delete({ where: { id } });
  else await db.event.update({ where: { id }, data: { deletedAt: new Date() } });
  await syncReminders(db, "event", id);
}

export async function restoreEvent(db: PrismaClient, userId: string, id: string) {
  await ownEvent(db, userId, id);
  const row = await db.event.update({ where: { id }, data: { deletedAt: null } });
  await syncReminders(db, "event", id);
  return toEvent(row);
}

export async function duplicateEvent(db: PrismaClient, userId: string, id: string) {
  const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, sourceType: _t, sourceId: _s, recurrence, ...rest } = await editableEvent(db, userId, id);
  void [_id, _c, _u, _d, _t, _s];
  const row = await db.event.create({ data: { ...rest, title: `${rest.title} (copy)`, recurrence: recurrence ?? Prisma.DbNull } });
  await syncReminders(db, "event", row.id);
  return toEvent(row);
}

export async function listDeletedEvents(db: PrismaClient, userId: string) {
  const rows = await db.event.findMany({ where: { userId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" }, take: 200 });
  return { events: rows.map(toEvent) };
}

// --- Occurrences ------------------------------------------------------------

/**
 * Expands events into occurrences overlapping [from, to) in the viewer's time
 * zone. Timed events keep their own zone's wall-clock time across DST; the
 * dates returned are the viewer's.
 */
export async function listOccurrences(
  db: PrismaClient,
  userId: string,
  range: { from: string; to: string; timeZone?: string; calendarIds?: string[]; q?: string },
): Promise<{ from: string; to: string; timeZone: string; occurrences: Occurrence[] }> {
  if (range.to <= range.from) throw new HttpError(400, "invalid_range", "to must be after from");
  if (daysBetween(range.from, range.to) > 400) throw new HttpError(400, "range_too_long", "Ask for at most 400 days at a time");
  const settings = await loadSettings(db, userId);
  const timeZone = range.timeZone && isTimeZone(range.timeZone) ? range.timeZone : settings.timeZone;
  await ensureDefaultCalendar(db, userId);

  const rangeStart = zonedToUtc(range.from, "00:00", timeZone);
  const rangeEnd = zonedToUtc(range.to, "00:00", timeZone);
  // Event-zone dates can differ from viewer dates by a day either way.
  const wideFrom = addDays(range.from, -1);
  const wideTo = addDays(range.to, 1);

  const rows = await db.event.findMany({
    where: {
      userId,
      deletedAt: null,
      calendar: { visible: true, ...(range.calendarIds?.length ? { id: { in: range.calendarIds } } : {}) },
      startDate: { lt: dateToDb(wideTo) },
      OR: [{ recurrenceEnd: null }, { recurrenceEnd: { gte: dateToDb(addDays(wideFrom, -366)) } }],
      ...(range.q ? { title: { contains: range.q, mode: "insensitive" as const } } : {}),
    },
    include: { calendar: true },
  });

  const out: Occurrence[] = [];
  for (const event of rows) {
    const span = daysBetween(dbToDate(event.startDate), dbToDate(event.endDate));
    const duration = event.endsAt.getTime() - event.startsAt.getTime();
    for (const date of occurrencesBetween(dbToDate(event.startDate), event.recurrence as Recurrence | null, wideFrom, wideTo, span)) {
      let startsAt: Date;
      let endsAt: Date;
      let startDate: string;
      let endDate: string;
      if (event.allDay) {
        startDate = date;
        endDate = addDays(date, span);
        if (endDate < range.from || startDate >= range.to) continue;
        startsAt = zonedToUtc(startDate, "00:00", timeZone);
        endsAt = zonedToUtc(addDays(endDate, 1), "00:00", timeZone);
      } else {
        startsAt = zonedToUtc(date, event.startTime ?? "00:00", event.timeZone);
        endsAt = new Date(startsAt.getTime() + duration);
        const overlaps = duration > 0 ? endsAt > rangeStart && startsAt < rangeEnd : startsAt >= rangeStart && startsAt < rangeEnd;
        if (!overlaps) continue;
        startDate = utcToZoned(startsAt, timeZone).date;
        endDate = utcToZoned(new Date(endsAt.getTime() - (duration > 0 ? 1 : 0)), timeZone).date;
      }
      out.push({
        key: `${event.id}:${date}`,
        eventId: event.id,
        calendarId: event.calendarId,
        title: event.title,
        location: event.location,
        color: (event.color ?? event.calendar.color) as Occurrence["color"],
        allDay: event.allDay,
        startDate,
        endDate,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        recurring: event.recurrence !== null,
        managedBy: managedBy(event.sourceType),
      });
    }
  }
  out.sort((a, b) => a.startDate.localeCompare(b.startDate) || Number(b.allDay) - Number(a.allDay) || a.startsAt.localeCompare(b.startsAt));
  return { from: range.from, to: range.to, timeZone, occurrences: out };
}

/**
 * Keeps a set of managed events whose source ids share a prefix ("tripId:"),
 * removing those whose items are gone.
 */
export async function syncManagedEventSet(
  db: PrismaClient,
  userId: string,
  type: ManagedSource,
  prefix: string,
  items: Array<{ id: string; event: Parameters<typeof syncManagedEvent>[3] }>,
) {
  const keep = new Set(items.filter((i) => i.event).map((i) => `${prefix}${i.id}`));
  const stale = await db.event.findMany({ where: { userId, sourceType: type, sourceId: { startsWith: prefix } }, select: { sourceId: true } });
  for (const row of stale) if (row.sourceId && !keep.has(row.sourceId)) await syncManagedEvent(db, userId, { type, id: row.sourceId }, null);
  for (const item of items) if (item.event) await syncManagedEvent(db, userId, { type, id: `${prefix}${item.id}` }, item.event);
}
