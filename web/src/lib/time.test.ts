import { describe, expect, it } from "vitest";
import { addDays, daysBetween, inQuietHours, isLocalDate, todayIn, utcToZoned, weekdayOf, zonedToUtc } from "./time";

describe("time", () => {
  it("validates local dates", () => {
    expect(isLocalDate("2026-02-28")).toBe(true);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("2026-2-3")).toBe(false);
  });

  it("does date arithmetic across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-09", "2027-01-08")).toBe(30);
    expect(weekdayOf("2026-12-09")).toBe(3); // Wednesday
  });

  it("converts wall-clock time to UTC", () => {
    expect(zonedToUtc("2026-12-09", "09:30", "Asia/Kolkata").toISOString()).toBe("2026-12-09T04:00:00.000Z");
    expect(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });

  it("handles DST gaps and overlaps", () => {
    // 2026-03-08 02:30 does not exist in New York: moves to 03:30 EDT.
    expect(zonedToUtc("2026-03-08", "02:30", "America/New_York").toISOString()).toBe("2026-03-08T07:30:00.000Z");
    // 2026-11-01 01:30 happens twice: the earlier (EDT) instant.
    expect(zonedToUtc("2026-11-01", "01:30", "America/New_York").toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("reads an instant in a zone", () => {
    expect(utcToZoned(new Date("2026-12-09T20:00:00Z"), "Asia/Kolkata")).toEqual({ date: "2026-12-10", time: "01:30", weekday: 4 });
    expect(todayIn("Pacific/Auckland", new Date("2026-12-09T12:00:00Z"))).toBe("2026-12-10");
  });

  it("checks quiet hours, including windows across midnight", () => {
    const at = (iso: string) => new Date(iso);
    expect(inQuietHours(at("2026-12-09T17:00:00Z"), "Asia/Kolkata", "22:00", "07:00")).toBe(true); // 22:30
    expect(inQuietHours(at("2026-12-09T01:00:00Z"), "Asia/Kolkata", "22:00", "07:00")).toBe(true); // 06:30
    expect(inQuietHours(at("2026-12-09T02:00:00Z"), "Asia/Kolkata", "22:00", "07:00")).toBe(false); // 07:30
    expect(inQuietHours(at("2026-12-09T07:30:00Z"), "Asia/Kolkata", "13:00", "14:00")).toBe(true); // 13:00
    expect(inQuietHours(at("2026-12-09T07:30:00Z"), "Asia/Kolkata", null, "14:00")).toBe(false);
  });
});
