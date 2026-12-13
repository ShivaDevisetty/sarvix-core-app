import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { RateAnswer } from "@/contract/cashflow";
import { crossRate } from "@/lib/money";
import { minuteDue } from "@/server/cron";

/**
 * Exchange rates (docs/adr/0020). ECB reference rates come once a day from
 * Frankfurter (no key; only the request itself is sent, nothing about any
 * person). A person's own manual rate always wins. When neither exists the
 * app asks for a rate instead of guessing.
 */

const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function fxEnabled() {
  return (process.env.FX_PROVIDER ?? "frankfurter") !== "off";
}

/** A JSON number from the feed as a plain decimal string (no exponent). */
function rateText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  const text = String(n);
  if (!/e/i.test(text)) return text;
  return n.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Fetches the latest ECB rates (EUR base) and stores them under the date the
 * feed reports. Safe to call often: a date already stored is skipped.
 */
export async function fetchDailyRates(
  db: PrismaClient,
  fetchImpl: typeof fetch = fetch,
) {
  if (!fxEnabled()) return { skipped: "disabled" as const };
  const url = process.env.FX_URL ?? "https://api.frankfurter.dev/v1/latest";
  const response = await fetchImpl(url, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return { error: `HTTP ${response.status}` };
  const body = (await response.json()) as {
    base?: string;
    date?: string;
    rates?: Record<string, number>;
  };
  if (
    body.base !== "EUR" ||
    !body.date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(body.date) ||
    !body.rates
  ) {
    return { error: "Unexpected response" };
  }
  const date = asDate(body.date);
  const existing = await db.exchangeRate.count({ where: { date } });
  if (existing > 0) return { date: body.date, stored: 0 };
  const rows = Object.entries(body.rates)
    .filter(([quote]) => /^[A-Z]{3}$/.test(quote))
    .map(([quote, n]) => ({ date, quote, rate: rateText(n) }))
    .filter(
      (r): r is { date: Date; quote: string; rate: string } => r.rate !== null,
    );
  rows.push({ date, quote: "EUR", rate: "1" });
  const { count } = await db.exchangeRate.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return { date: body.date, stored: count };
}

/** ECB rate EUR -> quote on or before `date`. */
async function ecb(db: PrismaClient, quote: string, date: Date) {
  if (quote === "EUR")
    return {
      rate: "1",
      date: null as Date | null,
      fetchedAt: null as Date | null,
    };
  const row = await db.exchangeRate.findFirst({
    where: { quote, date: { lte: date } },
    orderBy: { date: "desc" },
  });
  return row
    ? { rate: row.rate, date: row.date, fetchedAt: row.fetchedAt }
    : null;
}

/**
 * The rate to convert `from` into `to` on `date`: the person's manual rate
 * (or the inverse of one they entered the other way round), else the ECB
 * cross rate, else none.
 */
export async function rateFor(
  db: PrismaClient,
  userId: string,
  from: string,
  to: string,
  date: string,
): Promise<RateAnswer> {
  const base = { from, to, date };
  if (from === to)
    return {
      ...base,
      rate: "1",
      source: "same",
      rateDate: date,
      fetchedAt: null,
    };
  const on = asDate(date);
  const manual = await db.manualRate.findFirst({
    where: {
      userId,
      OR: [
        { from, to },
        { from: to, to: from },
      ],
      validFrom: { lte: on },
    },
    orderBy: [{ validFrom: "desc" }, { updatedAt: "desc" }],
  });
  if (manual) {
    const rate =
      manual.from === from ? manual.rate : crossRate(manual.rate, "1");
    return {
      ...base,
      rate,
      source: "manual",
      rateDate: day(manual.validFrom),
      fetchedAt: manual.updatedAt.toISOString(),
    };
  }
  const [a, b] = await Promise.all([ecb(db, from, on), ecb(db, to, on)]);
  if (a && b) {
    const dates = [a.date, b.date].filter((d): d is Date => d !== null);
    const rateDate = dates.length
      ? day(new Date(Math.min(...dates.map((d) => d.getTime()))))
      : date;
    const fetched = [a.fetchedAt, b.fetchedAt].filter(
      (d): d is Date => d !== null,
    );
    return {
      ...base,
      rate: crossRate(a.rate, b.rate),
      source: "ecb",
      rateDate,
      fetchedAt: fetched.length
        ? new Date(Math.max(...fetched.map((d) => d.getTime()))).toISOString()
        : null,
    };
  }
  return { ...base, rate: null, source: null, rateDate: null, fetchedAt: null };
}

/** Rates for a chart: one point per stored ECB day (manual rates as steps). */
export async function rateHistory(
  db: PrismaClient,
  userId: string,
  from: string,
  to: string,
  start: string,
  end: string,
) {
  const range = { gte: asDate(start), lte: asDate(end) };
  const manual = await db.manualRate.findMany({
    where: { userId, from, to, validFrom: range },
    orderBy: { validFrom: "asc" },
  });
  if (manual.length > 0)
    return {
      from,
      to,
      points: manual.map((m) => ({ date: day(m.validFrom), rate: m.rate })),
    };
  const quotes = [from, to].filter((q) => q !== "EUR");
  const rows = await db.exchangeRate.findMany({
    where: { quote: { in: quotes }, date: range },
    orderBy: { date: "asc" },
  });
  const byDate = new Map<string, Map<string, string>>();
  for (const r of rows) {
    const k = day(r.date);
    if (!byDate.has(k)) byDate.set(k, new Map([["EUR", "1"]]));
    byDate.get(k)!.set(r.quote, r.rate);
  }
  const points: { date: string; rate: string }[] = [];
  for (const [date, m] of byDate) {
    const a = m.get(from);
    const b = m.get(to);
    if (a && b) points.push({ date, rate: crossRate(a, b) });
  }
  return { from, to, points };
}

/**
 * Looks up several rates at once for one date, remembering answers so a list
 * of entries in a few currencies costs a few queries, not one per entry.
 */
export function rateCache(db: PrismaClient, userId: string) {
  const seen = new Map<string, Promise<RateAnswer>>();
  return (from: string, to: string, date: string) => {
    const key = `${from}>${to}@${date}`;
    if (!seen.has(key)) seen.set(key, rateFor(db, userId, from, to, date));
    return seen.get(key)!;
  };
}

export async function answerRate(
  db: PrismaClient,
  userId: string,
  q: { from: string; to: string; date?: string },
) {
  return rateFor(
    db,
    userId,
    q.from,
    q.to,
    q.date ?? new Date().toISOString().slice(0, 10),
  );
}

export async function answerHistory(
  db: PrismaClient,
  userId: string,
  q: { from: string; to: string; start: string; end: string },
) {
  return rateHistory(db, userId, q.from, q.to, q.start, q.end);
}

/**
 * From the cron: ECB publishes around 16:00 CET, so the feed is tried at
 * minute 35 of each hour from 16:00 to 23:00 UTC until today's rates are in.
 * Weekends and holidays have no new rates; the stored date check makes those
 * tries cheap. Failures are retried on the next try.
 */
export async function dailyRatesDue(db: PrismaClient, now = new Date()) {
  if (!fxEnabled() || !minuteDue(now, 35) || now.getUTCHours() < 16)
    return null;
  const todayUtc = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (await db.exchangeRate.findFirst({ where: { date: todayUtc } }))
    return null;
  try {
    return await fetchDailyRates(db);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "fetch failed" };
  }
}
