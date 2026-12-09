import { describe, expect, it } from "vitest";
import { lastOccurrence, nextOccurrenceAfter, occurrenceDates, occurrencesBetween, type Recurrence } from "./recurrence";

const take = (start: string, rule: Recurrence, n: number) => {
  const out: string[] = [];
  for (const date of occurrenceDates(start, rule)) {
    out.push(date);
    if (out.length === n) break;
  }
  return out;
};

describe("recurrence", () => {
  it("repeats daily with an interval", () => {
    expect(take("2026-12-30", { freq: "daily", interval: 2 }, 3)).toEqual(["2026-12-30", "2027-01-01", "2027-01-03"]);
  });

  it("repeats weekly on chosen weekdays, Monday-based weeks", () => {
    // Wed 9 Dec; Mon/Wed/Fri every 2 weeks
    expect(take("2026-12-09", { freq: "weekly", interval: 2, weekdays: [1, 3, 5] }, 5)).toEqual([
      "2026-12-09",
      "2026-12-11",
      "2026-12-21",
      "2026-12-23",
      "2026-12-25",
    ]);
    expect(take("2026-12-13", { freq: "weekly", interval: 1, weekdays: [0] }, 2)).toEqual(["2026-12-13", "2026-12-20"]);
  });

  it("skips months without the day, and non-leap years for 29 February", () => {
    expect(take("2026-01-31", { freq: "monthly", interval: 1 }, 4)).toEqual(["2026-01-31", "2026-03-31", "2026-05-31", "2026-07-31"]);
    expect(take("2028-02-29", { freq: "yearly", interval: 1 }, 2)).toEqual(["2028-02-29", "2032-02-29"]);
    expect(take("2026-11-15", { freq: "monthly", interval: 3 }, 3)).toEqual(["2026-11-15", "2027-02-15", "2027-05-15"]);
  });

  it("stops at until or count", () => {
    expect([...occurrenceDates("2026-12-01", { freq: "daily", interval: 1, until: "2026-12-03" })]).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect([...occurrenceDates("2026-12-01", { freq: "weekly", interval: 1, weekdays: [2, 4], count: 3 })]).toEqual([
      "2026-12-01",
      "2026-12-03",
      "2026-12-08",
    ]);
    expect(lastOccurrence("2026-12-01", { freq: "monthly", interval: 1, count: 3 })).toBe("2027-02-01");
    expect(lastOccurrence("2026-12-01", { freq: "monthly", interval: 1 })).toBeNull();
    expect(lastOccurrence("2026-12-01", null)).toBe("2026-12-01");
  });

  it("finds occurrences overlapping a range, including multi-day spans", () => {
    expect(occurrencesBetween("2026-11-30", { freq: "weekly", interval: 1 }, "2026-12-08", "2026-12-15")).toEqual(["2026-12-14"]);
    // A 3-day event starting 6 Dec still overlaps a range from 8 Dec.
    expect(occurrencesBetween("2026-11-29", { freq: "weekly", interval: 1 }, "2026-12-08", "2026-12-15", 2)).toEqual(["2026-12-06", "2026-12-13"]);
    expect(occurrencesBetween("2026-12-10", null, "2026-12-01", "2027-01-01")).toEqual(["2026-12-10"]);
  });

  it("finds the next occurrence after a date", () => {
    expect(nextOccurrenceAfter("2026-12-09", { freq: "weekly", interval: 1, weekdays: [1, 5] }, "2026-12-11")).toBe("2026-12-14");
    expect(nextOccurrenceAfter("2026-12-09", { freq: "daily", interval: 1, until: "2026-12-10" }, "2026-12-10")).toBeUndefined();
  });
});
