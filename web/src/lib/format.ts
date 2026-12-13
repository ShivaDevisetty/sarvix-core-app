import { addDays, type LocalDate, todayIn, utcToZoned, zonedToUtc } from "./time";

/** Markdown source reduced to readable plain text for previews and snippets. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+\.|>)\s+/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|~~|`)(.+?)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** The account preferences every date and time display needs. */
export type DisplayPrefs = {
  locale: string;
  timeZone: string;
  dateFormat: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD" | string;
  timeFormat: "12h" | "24h" | string;
  weekStart: number;
};

/** A local date in the account's chosen date format. */
export function formatDate(date: LocalDate, prefs: Pick<DisplayPrefs, "dateFormat">): string {
  const [y, m, d] = date.split("-");
  if (prefs.dateFormat === "MM/DD/YYYY") return `${m}/${d}/${y}`;
  if (prefs.dateFormat === "YYYY-MM-DD") return date;
  return `${d}/${m}/${y}`;
}

/** "Today", "Tomorrow", "Yesterday", a weekday within a week, else the date. */
export function relativeDay(date: LocalDate, prefs: DisplayPrefs, now = new Date()): string {
  const today = todayIn(prefs.timeZone, now);
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  if (date === addDays(today, -1)) return "Yesterday";
  if (date > today && date < addDays(today, 7)) return weekdayName(date, prefs.locale);
  return formatDate(date, prefs);
}

export function weekdayName(date: LocalDate, locale: string, style: "long" | "short" | "narrow" = "long") {
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

export function monthTitle(date: LocalDate, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "HH:MM" local time shown in 12- or 24-hour style. */
export function formatClock(time: string, prefs: Pick<DisplayPrefs, "timeFormat">): string {
  if (prefs.timeFormat !== "12h") return time;
  const [h, m] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** An instant as local time in the account's zone. */
export function formatInstantTime(iso: string, prefs: DisplayPrefs): string {
  return formatClock(utcToZoned(new Date(iso), prefs.timeZone).time, prefs);
}

/** An instant as "Today 9:30 AM" style text. */
export function formatInstant(iso: string, prefs: DisplayPrefs): string {
  const local = utcToZoned(new Date(iso), prefs.timeZone);
  return `${relativeDay(local.date, prefs)} ${formatClock(local.time, prefs)}`;
}

/** Converts a <input type="datetime-local"> value in the account zone to ISO. */
export function localInputToIso(value: string, timeZone: string): string | null {
  if (!value) return null;
  const [date, time] = value.split("T");
  return zonedToUtc(date, time.slice(0, 5), timeZone).toISOString();
}

/** ISO instant to a datetime-local input value in the account zone. */
export function isoToLocalInput(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const local = utcToZoned(new Date(iso), timeZone);
  return `${local.date}T${local.time}`;
}

/** Monday- or Sunday-first start of the week containing a date. */
export function startOfWeek(date: LocalDate, weekStart: number): LocalDate {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day - weekStart + 7) % 7));
}
