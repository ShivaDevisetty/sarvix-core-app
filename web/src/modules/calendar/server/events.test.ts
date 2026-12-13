import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type Occ = { title: string; startDate: string; endDate: string; startsAt: string; endsAt: string; allDay: boolean; color: string };

describe.skipIf(!process.env.DATABASE_URL)("calendar API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let events: typeof import("@/app/api/v1/events/route");
  let one: typeof import("@/app/api/v1/events/[id]/route");
  let calendars: typeof import("@/app/api/v1/calendars/route");
  let calendar: typeof import("@/app/api/v1/calendars/[id]/route");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("cal-a"), createTestAccount("cal-b")]);
    const { requireDb } = await import("@/server/db");
    await requireDb().userSettings.update({ where: { userId: a.userId }, data: { timeZone: "Asia/Kolkata" } });
    events = await import("@/app/api/v1/events/route");
    one = await import("@/app/api/v1/events/[id]/route");
    calendars = await import("@/app/api/v1/calendars/route");
    calendar = await import("@/app/api/v1/calendars/[id]/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  const create = async (body: Record<string, unknown>, acc = a) => {
    const res = await events.POST(acc.req("/api/v1/events", { method: "POST", body }), ctx());
    expect(res.status, await res.clone().text()).toBe(201);
    return res.json();
  };
  const range = async (from: string, to: string, acc = a): Promise<Occ[]> =>
    (await (await events.GET(acc.req(`/api/v1/events?from=${from}&to=${to}`), ctx())).json()).occurrences;

  it("gives every account exactly one default calendar, even under parallel first requests", async () => {
    await Promise.all([
      calendars.GET(a.req("/api/v1/calendars"), ctx()),
      calendars.GET(a.req("/api/v1/calendars"), ctx()),
      events.GET(a.req("/api/v1/events?from=2026-12-01&to=2026-12-02"), ctx()),
    ]);
    const body = await (await calendars.GET(a.req("/api/v1/calendars"), ctx())).json();
    expect(body.calendars).toEqual([expect.objectContaining({ name: "Personal", isDefault: true, visible: true })]);
  });

  it("stores timed events in the account's zone and returns UTC instants", async () => {
    const event = await create({ title: "Dentist", allDay: false, startDate: "2026-12-14", startTime: "09:30", endDate: "2026-12-14", endTime: "10:15", location: "Indiranagar" });
    expect(event).toMatchObject({ timeZone: "Asia/Kolkata", startTime: "09:30", recurrence: null });
    const occ = (await range("2026-12-14", "2026-12-15")).find((o) => o.title === "Dentist")!;
    expect(occ).toMatchObject({ startsAt: "2026-12-14T04:00:00.000Z", endsAt: "2026-12-14T04:45:00.000Z", startDate: "2026-12-14", color: "blue" });
    expect(await range("2026-12-15", "2026-12-16")).toHaveLength(0);
  });

  it("expands repeating events and keeps wall-clock time across DST", async () => {
    await create({
      title: "Standup",
      allDay: false,
      timeZone: "America/New_York",
      startDate: "2026-10-26",
      startTime: "09:00",
      endDate: "2026-10-26",
      endTime: "09:15",
      recurrence: { freq: "weekly", interval: 1, weekdays: [1], count: 3 },
    });
    const occ = (await range("2026-10-01", "2026-12-01")).filter((o) => o.title === "Standup");
    // 9:00 New York = 13:00 UTC in EDT, 14:00 UTC after 1 November.
    expect(occ.map((o) => o.startsAt)).toEqual(["2026-10-26T13:00:00.000Z", "2026-11-02T14:00:00.000Z", "2026-11-09T14:00:00.000Z"]);
  });

  it("handles multi-day all-day events overlapping the range", async () => {
    await create({ title: "Goa trip", allDay: true, startDate: "2026-12-24", endDate: "2026-12-27" });
    const occ = (await range("2026-12-26", "2026-12-27")).find((o) => o.title === "Goa trip")!;
    expect(occ).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2026-12-27", startsAt: "2026-12-23T18:30:00.000Z" });
    expect((await range("2026-12-28", "2027-01-01")).find((o) => o.title === "Goa trip")).toBeUndefined();
  });

  it("validates events", async () => {
    for (const body of [
      { title: "x", allDay: false, startDate: "2026-12-10", endDate: "2026-12-10" },
      { title: "x", allDay: true, startDate: "2026-12-10", endDate: "2026-12-09" },
      { title: "x", allDay: false, startDate: "2026-12-10", startTime: "10:00", endDate: "2026-12-10", endTime: "09:00" },
      { title: "x", allDay: true, startDate: "2026-12-10", endDate: "2026-12-10", timeZone: "Mars/Base" },
      { title: "x", allDay: true, startDate: "2026-12-10", endDate: "2026-12-10", reminderMinutes: [1, 2, 3, 4, 5, 6] },
      { title: "x", allDay: true, startDate: "2026-12-10", endDate: "2026-12-10", recurrence: { freq: "daily", interval: 1, until: "2026-12-01" } },
    ]) {
      const res = await events.POST(a.req("/api/v1/events", { method: "POST", body }), ctx());
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect((await events.GET(a.req("/api/v1/events?from=2026-12-10&to=2026-12-01"), ctx())).status).toBe(400);
  });

  it("hides events of hidden calendars and deletes calendars with their events", async () => {
    const work = await (await calendars.POST(a.req("/api/v1/calendars", { method: "POST", body: { name: "Work", color: "orange" } }), ctx())).json();
    await create({ title: "Review", calendarId: work.id, allDay: true, startDate: "2026-12-16", endDate: "2026-12-16" });
    expect((await range("2026-12-16", "2026-12-17")).find((o) => o.title === "Review")?.color).toBe("orange");
    await calendar.PATCH(a.req(`/api/v1/calendars/${work.id}`, { method: "PATCH", body: { visible: false } }), ctx({ id: work.id }));
    expect((await range("2026-12-16", "2026-12-17")).find((o) => o.title === "Review")).toBeUndefined();
    expect((await calendar.DELETE(a.req(`/api/v1/calendars/${work.id}`, { method: "DELETE" }), ctx({ id: work.id }))).status).toBe(204);
    const def = (await (await calendars.GET(a.req("/api/v1/calendars"), ctx())).json()).calendars[0];
    expect((await calendar.DELETE(a.req(`/api/v1/calendars/${def.id}`, { method: "DELETE" }), ctx({ id: def.id }))).status).toBe(400);
  });

  it("replaces and deletes events, and keeps accounts apart", async () => {
    const event = await create({ title: "Call", allDay: true, startDate: "2026-12-18", endDate: "2026-12-18" });
    const p = ctx({ id: event.id });
    const put = await one.PUT(a.req(`/api/v1/events/${event.id}`, { method: "PUT", body: { title: "Call mum", allDay: true, startDate: "2026-12-19", endDate: "2026-12-19" } }), p);
    expect((await put.json()).startDate).toBe("2026-12-19");
    expect((await one.GET(b.req(`/api/v1/events/${event.id}`), p)).status).toBe(404);
    expect((await range("2026-12-19", "2026-12-20", b))).toHaveLength(0);
    const foreign = await events.POST(b.req("/api/v1/events", { method: "POST", body: { title: "x", calendarId: event.calendarId, allDay: true, startDate: "2026-12-19", endDate: "2026-12-19" } }), ctx());
    expect(foreign.status).toBe(404);
    await one.DELETE(a.req(`/api/v1/events/${event.id}`, { method: "DELETE" }), p);
    expect((await range("2026-12-19", "2026-12-20")).find((o) => o.title === "Call mum")).toBeUndefined();
  });
});
