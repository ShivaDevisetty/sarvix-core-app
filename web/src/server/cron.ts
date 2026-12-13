/**
 * How often the reminder job is called, in minutes. Production calls it every
 * minute; the free test site every 15 so its database can sleep
 * (docs/adr/0002). Invalid values fall back to 1. Must divide an hour evenly.
 */
export function cronInterval(value = process.env.CRON_INTERVAL_MINUTES): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 60 && 60 % n === 0 ? n : 1;
}

/**
 * True when `minute` of the hour falls inside the slot `now` belongs to, so
 * work planned for that minute runs once an hour at any interval. With an
 * interval of 1 this is simply "is it that minute".
 */
export function minuteDue(now: Date, minute: number, interval = cronInterval()): boolean {
  return Math.floor(now.getUTCMinutes() / interval) === Math.floor(minute / interval);
}
