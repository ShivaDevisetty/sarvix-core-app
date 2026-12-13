import { describe, expect, it } from "vitest";
import { cronInterval, minuteDue } from "./cron";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 13, 16, minute, 20));

/** Ticks in one hour that run the work planned for `minute`. */
const runs = (minute: number, interval: number, delay = 0) =>
  Array.from({ length: 60 / interval }, (_, i) => i * interval + delay).filter((m) => minuteDue(at(m), minute, interval));

describe("cron slots", () => {
  it("runs exactly on the minute when called every minute", () => {
    expect(runs(0, 1)).toEqual([0]);
    expect(runs(35, 1)).toEqual([35]);
  });

  it("runs once an hour when called every 15 minutes, even if a call is late", () => {
    expect(runs(0, 15)).toEqual([0]);
    expect(runs(35, 15)).toEqual([30]);
    expect(runs(0, 15, 2)).toEqual([2]);
    expect(runs(35, 15, 2)).toEqual([32]);
  });

  it("falls back to every minute for missing or unusable values", () => {
    for (const value of [undefined, "", "0", "-5", "7", "1.5", "abc", "90"]) expect(cronInterval(value ?? "")).toBe(1);
    expect(cronInterval("15")).toBe(15);
  });
});
