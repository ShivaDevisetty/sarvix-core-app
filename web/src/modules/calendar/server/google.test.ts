import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestAccount, deleteTestAccounts, type TestAccount } from "@/test/accounts";
import { requireDb } from "@/server/db";
import { createEvent, deleteEvent, replaceEvent, syncManagedEvent } from "./events";
import { disconnectGoogle, fromRrule, type GCalendar, type GEvent, type GoogleCalendarApi, googleStatus, syncGoogle, toRrule, updateGoogle } from "./google";

/** In-memory Google Calendar with incremental sync tokens. */
function fakeGoogle() {
  let seq = 0;
  let ids = 0;
  const calendars = new Map<string, { info: GCalendar; events: Map<string, GEvent & { seq: number }> }>();
  const addCalendar = (id: string, summary: string) => calendars.set(id, { info: { id, summary, accessRole: "owner" }, events: new Map() });
  const put = (calendarId: string, e: Partial<GEvent> & { id?: string }) => {
    const id = e.id ?? `g${++ids}`;
    const cal = calendars.get(calendarId)!;
    const prev = cal.events.get(id);
    const next = { ...prev, ...e, id, status: e.status ?? "confirmed", updated: new Date(Date.now() + ++seq * 1000).toISOString(), etag: `"${seq}"`, seq };
    cal.events.set(id, next as GEvent & { seq: number });
    return next as GEvent;
  };
  const api: GoogleCalendarApi = {
    async listCalendars() {
      return [...calendars.values()].map((c) => c.info);
    },
    async createCalendar(name) {
      const id = `cal${++ids}`;
      addCalendar(id, name);
      return calendars.get(id)!.info;
    },
    async listEvents(calendarId, from) {
      const cal = calendars.get(calendarId)!;
      const since = from.syncToken ? Number(from.syncToken) : 0;
      const items = [...cal.events.values()].filter((e) => e.seq > since && (from.syncToken || e.status !== "cancelled"));
      return { items, nextSyncToken: String(seq) };
    },
    async insertEvent(calendarId, e) {
      return put(calendarId, e);
    },
    async patchEvent(calendarId, id, e) {
      return put(calendarId, { ...e, id });
    },
    async deleteEvent(calendarId, id) {
      if (calendars.get(calendarId)?.events.has(id)) put(calendarId, { id, status: "cancelled" });
    },
    async deleteCalendar(calendarId) {
      calendars.delete(calendarId);
    },
  };
  return { api, calendars, addCalendar, put };
}

const db = requireDb();
let account: TestAccount;
let g: ReturnType<typeof fakeGoogle>;

async function connect() {
  await db.calendarConnection.create({ data: { userId: account.userId, accountId: "sub1", accountEmail: "person@example.test", refreshToken: "sealed", exportEnabled: true } });
}

describe("Google Calendar sync", () => {
  beforeAll(async () => {
    account = await createTestAccount("gcal");
  });
  afterAll(() => deleteTestAccounts(account));
  beforeEach(async () => {
    await db.externalEventLink.deleteMany({ where: { userId: account.userId } });
    await db.calendarConnection.deleteMany({ where: { userId: account.userId } });
    await db.event.deleteMany({ where: { userId: account.userId } });
    await db.calendar.deleteMany({ where: { userId: account.userId } });
    g = fakeGoogle();
    g.addCalendar("work@example.test", "Work");
    await connect();
  });

  it("imports chosen calendars, then only what changed", async () => {
    g.put("work@example.test", { summary: "Standup", start: { dateTime: "2026-12-14T04:30:00Z", timeZone: "Asia/Kolkata" }, end: { dateTime: "2026-12-14T05:00:00Z", timeZone: "Asia/Kolkata" }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"] });
    g.put("work@example.test", { summary: "Offsite", start: { date: "2026-12-20" }, end: { date: "2026-12-22" } });
    const status = await updateGoogle(db, account.userId, { importCalendarIds: ["work@example.test"] }, g.api);
    expect(status.connection?.calendars).toContainEqual({ id: "work@example.test", name: "Work", imported: true });

    const first = await syncGoogle(db, account.userId, g.api);
    expect(first.imported).toBe(2);
    const events = await db.event.findMany({ where: { userId: account.userId }, orderBy: { startsAt: "asc" } });
    expect(events.map((e) => e.title)).toEqual(["Standup", "Offsite"]);
    expect(events[0]).toMatchObject({ startTime: "10:00", timeZone: "Asia/Kolkata", recurrence: { freq: "weekly", weekdays: [1, 3] } });
    expect(events[1]).toMatchObject({ allDay: true });
    expect(events[1]!.endDate.toISOString().slice(0, 10)).toBe("2026-12-21");

    // Nothing changed: nothing is imported again, nothing is copied back.
    expect(await syncGoogle(db, account.userId, g.api)).toEqual({ imported: 0, exported: 0, removed: 0 });

    // Deleted in Google: moved to the trash here.
    const offsite = [...g.calendars.get("work@example.test")!.events.values()].find((e) => e.summary === "Offsite")!;
    await g.api.deleteEvent("work@example.test", offsite.id);
    expect((await syncGoogle(db, account.userId, g.api)).removed).toBe(1);
    expect((await db.event.findFirst({ where: { title: "Offsite", userId: account.userId } }))?.deletedAt).not.toBeNull();
  });

  it("copies Sarvix events to a Sarvix calendar in Google, and edits and deletes follow", async () => {
    const event = await createEvent(db, account.userId, { title: "Dentist", allDay: false, startDate: "2026-12-15", startTime: "09:00", endDate: "2026-12-15", endTime: "09:30", timeZone: "Asia/Kolkata" });
    expect((await syncGoogle(db, account.userId, g.api)).exported).toBe(1);
    const conn = await db.calendarConnection.findUniqueOrThrow({ where: { userId: account.userId } });
    const copy = () => [...g.calendars.get(conn.exportCalendarId!)!.events.values()][0]!;
    expect(g.calendars.get(conn.exportCalendarId!)!.info.summary).toBe("Sarvix");
    expect(copy()).toMatchObject({ summary: "Dentist", start: { dateTime: "2026-12-15T03:30:00.000Z" } });

    await replaceEvent(db, account.userId, event.id, { title: "Dentist (moved)", allDay: false, startDate: "2026-12-16", startTime: "09:00", endDate: "2026-12-16", endTime: "09:30" });
    expect((await syncGoogle(db, account.userId, g.api)).exported).toBe(1);
    expect(copy().summary).toBe("Dentist (moved)");

    await deleteEvent(db, account.userId, event.id);
    expect((await syncGoogle(db, account.userId, g.api)).removed).toBe(1);
    expect(copy().status).toBe("cancelled");
  });

  it("copies another module's events only when chosen, and never with their details", async () => {
    await syncManagedEvent(db, account.userId, { type: "id_expiry", id: "doc1" }, { title: "Passport P1234567 expires", date: "2027-03-01", reminderDays: [30] });
    await syncGoogle(db, account.userId, g.api);
    let conn = await db.calendarConnection.findUniqueOrThrow({ where: { userId: account.userId } });
    expect(conn.exportCalendarId).toBeNull();

    await updateGoogle(db, account.userId, { exportModules: ["ids"] }, g.api);
    await syncGoogle(db, account.userId, g.api);
    conn = await db.calendarConnection.findUniqueOrThrow({ where: { userId: account.userId } });
    const [copy] = [...g.calendars.get(conn.exportCalendarId!)!.events.values()];
    expect(copy).toMatchObject({ summary: "Document renewal", description: "" });
    expect(JSON.stringify(copy)).not.toContain("P1234567");

    // Turning the module off removes its copies.
    await updateGoogle(db, account.userId, { exportModules: [] }, g.api);
    expect((await syncGoogle(db, account.userId, g.api)).removed).toBe(1);
  });

  it("the newer change wins when both sides edited", async () => {
    g.put("work@example.test", { id: "e1", summary: "Review", start: { date: "2026-12-18" }, end: { date: "2026-12-19" } });
    await updateGoogle(db, account.userId, { importCalendarIds: ["work@example.test"] }, g.api);
    await syncGoogle(db, account.userId, g.api);
    const local = await db.event.findFirstOrThrow({ where: { userId: account.userId, title: "Review" } });

    // Edited here, then later in Google: Google's version wins.
    await replaceEvent(db, account.userId, local.id, { title: "Review (here)", allDay: true, startDate: "2026-12-18", endDate: "2026-12-18" });
    g.put("work@example.test", { id: "e1", summary: "Review (Google)" });
    await syncGoogle(db, account.userId, g.api);
    expect((await db.event.findUniqueOrThrow({ where: { id: local.id } })).title).toBe("Review (Google)");

    // Edited in Google, then later here: ours wins and is sent back.
    const stale = g.put("work@example.test", { id: "e1", summary: "Review (old Google)" });
    await db.event.update({ where: { id: local.id }, data: { title: "Review (newest)", updatedAt: new Date(Date.parse(stale.updated!) + 60_000) } });
    await syncGoogle(db, account.userId, g.api);
    expect((await db.event.findUniqueOrThrow({ where: { id: local.id } })).title).toBe("Review (newest)");
    expect(g.calendars.get("work@example.test")!.events.get("e1")!.summary).toBe("Review (newest)");
  });

  it("disconnecting removes imported copies and, if asked, the Sarvix calendar in Google", async () => {
    g.put("work@example.test", { summary: "Imported", start: { date: "2026-12-18" }, end: { date: "2026-12-19" } });
    await updateGoogle(db, account.userId, { importCalendarIds: ["work@example.test"] }, g.api);
    await createEvent(db, account.userId, { title: "Mine", allDay: true, startDate: "2026-12-19", endDate: "2026-12-19" });
    await syncGoogle(db, account.userId, g.api);
    const conn = await db.calendarConnection.findUniqueOrThrow({ where: { userId: account.userId } });

    await disconnectGoogle(db, account.userId, true, g.api);
    expect(g.calendars.has(conn.exportCalendarId!)).toBe(false);
    expect(g.calendars.get("work@example.test")!.events.size).toBe(1); // their own calendar is untouched
    expect(await db.event.findMany({ where: { userId: account.userId }, select: { title: true } })).toEqual([{ title: "Mine" }]);
    expect(await db.externalEventLink.count({ where: { userId: account.userId } })).toBe(0);
    expect((await googleStatus(db, account.userId, g.api)).connection).toBeNull();
  });

  it("maps repeat rules both ways", () => {
    expect(toRrule({ freq: "weekly", interval: 2, weekdays: [1, 5], until: "2027-01-31", count: null }, true)).toBe("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;UNTIL=20270131");
    expect(fromRrule(["RRULE:FREQ=MONTHLY;COUNT=6"])).toEqual({ freq: "monthly", interval: 1, weekdays: null, until: null, count: 6 });
    expect(fromRrule(["RRULE:FREQ=WEEKLY;BYDAY=1MO,TU;UNTIL=20270131T235959Z"])).toMatchObject({ weekdays: [1, 2], until: "2027-01-31" });
    expect(fromRrule(["RRULE:FREQ=SECONDLY"])).toBeNull();
  });
});
