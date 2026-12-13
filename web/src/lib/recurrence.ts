import { addDays, dateToDb, dbToDate, type LocalDate, weekdayOf } from "./time";

/**
 * Repeat rule shared by events and tasks (contract `Recurrence`). Dates are
 * local; the first occurrence is always the start date.
 */
export type Recurrence = {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  /** Weekly only: 0 = Sunday … 6 = Saturday. Defaults to the start's weekday. */
  weekdays?: number[] | null;
  /** Last date an occurrence may start (inclusive). */
  until?: LocalDate | null;
  /** Total number of occurrences, including the first. */
  count?: number | null;
};

const MAX_STEPS = 100_000;

function dateFromParts(year: number, month: number, day: number): LocalDate | undefined {
  const d = new Date(Date.UTC(year, month, day));
  return d.getUTCMonth() === ((month % 12) + 12) % 12 && d.getUTCDate() === day ? dbToDate(d) : undefined;
}

/** Every occurrence date in order, starting with `start`. Infinite unless the rule ends. */
export function* occurrenceDates(start: LocalDate, rule: Recurrence | null | undefined): Generator<LocalDate> {
  if (!rule) {
    yield start;
    return;
  }
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  let emitted = 0;
  const ok = (date: LocalDate) => !(rule.until && date > rule.until) && !(rule.count && emitted >= rule.count);
  const startDate = dateToDb(start);

  if (rule.freq === "daily") {
    for (let date = start; ok(date); date = addDays(date, interval)) {
      emitted++;
      yield date;
    }
    return;
  }

  if (rule.freq === "weekly") {
    const days = [...new Set(rule.weekdays?.length ? rule.weekdays : [weekdayOf(start)])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const weekStart = addDays(start, -((weekdayOf(start) + 6) % 7)); // Monday of the start week
    for (let week = 0; week < MAX_STEPS; week += interval) {
      for (const day of days) {
        const date = addDays(weekStart, week * 7 + ((day + 6) % 7));
        if (date < start) continue;
        if (!ok(date)) return;
        emitted++;
        yield date;
      }
    }
    return;
  }

  const year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth();
  const day = startDate.getUTCDate();
  for (let step = 0; step < MAX_STEPS; step++) {
    const date =
      rule.freq === "monthly"
        ? dateFromParts(year + Math.floor((month + step * interval) / 12), (month + step * interval) % 12, day)
        : dateFromParts(year + step * interval, month, day);
    if (!date) continue; // 31st in a 30-day month, 29 February in other years
    if (!ok(date)) return;
    emitted++;
    yield date;
  }
}

/**
 * Occurrence start dates whose span (`spanDays` long, inclusive) overlaps
 * [from, toExclusive).
 */
export function occurrencesBetween(
  start: LocalDate,
  rule: Recurrence | null | undefined,
  from: LocalDate,
  toExclusive: LocalDate,
  spanDays = 0,
  limit = 1000,
): LocalDate[] {
  const result: LocalDate[] = [];
  for (const date of occurrenceDates(start, rule)) {
    if (date >= toExclusive || result.length >= limit) break;
    if (addDays(date, spanDays) >= from) result.push(date);
  }
  return result;
}

/** First occurrence strictly after `after`, if any. */
export function nextOccurrenceAfter(start: LocalDate, rule: Recurrence | null | undefined, after: LocalDate): LocalDate | undefined {
  for (const date of occurrenceDates(start, rule)) if (date > after) return date;
  return undefined;
}

/** Date of the last occurrence, or null when the rule repeats forever. */
export function lastOccurrence(start: LocalDate, rule: Recurrence | null | undefined): LocalDate | null {
  if (!rule) return start;
  if (!rule.until && !rule.count) return null;
  let last = start;
  for (const date of occurrenceDates(start, rule)) last = date;
  return last;
}
