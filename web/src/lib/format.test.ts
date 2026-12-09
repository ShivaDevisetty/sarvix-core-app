import { describe, expect, it } from "vitest";
import { formatClock, formatDate, isoToLocalInput, localInputToIso, relativeDay, startOfWeek } from "./format";

const prefs = { locale: "en-IN", timeZone: "Asia/Kolkata", dateFormat: "DD/MM/YYYY", timeFormat: "12h", weekStart: 1 };

describe("format", () => {
  it("formats dates and clocks per account preferences", () => {
    expect(formatDate("2026-12-09", prefs)).toBe("09/12/2026");
    expect(formatDate("2026-12-09", { dateFormat: "MM/DD/YYYY" })).toBe("12/09/2026");
    expect(formatClock("00:05", prefs)).toBe("12:05 AM");
    expect(formatClock("13:30", prefs)).toBe("1:30 PM");
    expect(formatClock("13:30", { timeFormat: "24h" })).toBe("13:30");
  });

  it("names nearby days", () => {
    const now = new Date("2026-12-09T06:00:00Z");
    expect(relativeDay("2026-12-09", prefs, now)).toBe("Today");
    expect(relativeDay("2026-12-10", prefs, now)).toBe("Tomorrow");
    expect(relativeDay("2026-12-12", prefs, now)).toBe("Saturday");
    expect(relativeDay("2026-12-30", prefs, now)).toBe("30/12/2026");
  });

  it("round-trips datetime-local values in the account zone", () => {
    const iso = localInputToIso("2026-12-09T21:15", "Asia/Kolkata");
    expect(iso).toBe("2026-12-09T15:45:00.000Z");
    expect(isoToLocalInput(iso, "Asia/Kolkata")).toBe("2026-12-09T21:15");
  });

  it("finds the start of the week", () => {
    expect(startOfWeek("2026-12-09", 1)).toBe("2026-12-07");
    expect(startOfWeek("2026-12-09", 0)).toBe("2026-12-06");
    expect(startOfWeek("2026-12-06", 1)).toBe("2026-11-30");
  });
});

describe("plainText", () => {
  it("drops Markdown markers but keeps the words", async () => {
    const { plainText } = await import("./format");
    expect(plainText("# Trip\n- Bring **charger** and _passport_\nSee [the plan](https://example.com) `now`")).toBe("Trip Bring charger and passport See the plan now");
  });
});
