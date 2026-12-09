/**
 * Calendar-date and time-zone helpers. Local dates are "YYYY-MM-DD" strings
 * and local times "HH:MM" (24-hour), always read in an IANA time zone.
 * Uses only Intl, so it runs the same on Node, Workers and in the browser.
 */

export type LocalDate = string;
export type LocalTime = string;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isLocalDate = (value: string) => DATE_RE.test(value) && dateToDb(value).toISOString().startsWith(value);
export const isLocalTime = (value: string) => TIME_RE.test(value);

const DAY_MS = 86_400_000;

/** Midnight UTC of a local date: how `date` columns round-trip through Prisma. */
export const dateToDb = (date: LocalDate) => new Date(`${date}T00:00:00Z`);
export const dbToDate = (value: Date): LocalDate => value.toISOString().slice(0, 10);

export const addDays = (date: LocalDate, days: number): LocalDate => dbToDate(new Date(dateToDb(date).getTime() + days * DAY_MS));
export const daysBetween = (from: LocalDate, to: LocalDate) => Math.round((dateToDb(to).getTime() - dateToDb(from).getTime()) / DAY_MS);
/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (date: LocalDate) => dateToDb(date).getUTCDay();

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(instant: Date, timeZone: string) {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, format);
  }
  const parts: Record<string, string> = {};
  for (const part of format.formatToParts(instant)) parts[part.type] = part.value;
  return parts;
}

/** Minutes the zone is ahead of UTC at that instant (IST = 330). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const p = partsIn(instant, timeZone);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/**
 * The UTC instant of a wall-clock time in a zone. A time skipped by a DST
 * change moves forward by the gap; an ambiguous one picks the earlier instant.
 */
export function zonedToUtc(date: LocalDate, time: LocalTime, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const before = zoneOffsetMinutes(new Date(wall - 43_200_000), timeZone);
  const after = zoneOffsetMinutes(new Date(wall + 43_200_000), timeZone);
  const valid = [wall - before * 60_000, wall - after * 60_000].filter(
    (candidate) => wall - zoneOffsetMinutes(new Date(candidate), timeZone) * 60_000 === candidate,
  );
  // No valid instant means the time falls in a DST gap: the pre-change
  // offset lands just after the gap.
  return new Date(valid.length ? Math.min(...valid) : wall - before * 60_000);
}

/** Local date, time and weekday of an instant in a zone. */
export function utcToZoned(instant: Date, timeZone: string): { date: LocalDate; time: LocalTime; weekday: number } {
  const p = partsIn(instant, timeZone);
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, time: `${p.hour}:${p.minute}`, weekday: weekdayOf(date) };
}

export const todayIn = (timeZone: string, now = new Date()): LocalDate => utcToZoned(now, timeZone).date;

const minutesOf = (time: LocalTime) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** Whether an instant falls in quiet hours; a window may cross midnight (22:00–07:00). */
export function inQuietHours(instant: Date, timeZone: string, start: LocalTime | null, end: LocalTime | null): boolean {
  if (!start || !end || start === end) return false;
  const now = minutesOf(utcToZoned(instant, timeZone).time);
  const from = minutesOf(start);
  const to = minutesOf(end);
  return from < to ? now >= from && now < to : now >= from || now < to;
}
