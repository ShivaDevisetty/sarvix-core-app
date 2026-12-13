import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, todayIn } from "@/lib/time";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

describe.skipIf(!process.env.DATABASE_URL)("reminder engine", () => {
  let a: TestAccount;
  let db: PrismaClient;
  let engine: typeof import("./reminders");
  let tasks: typeof import("@/app/api/v1/tasks/route");
  let task: typeof import("@/app/api/v1/tasks/[id]/route");
  let events: typeof import("@/app/api/v1/events/route");
  let notes: typeof import("@/app/api/v1/notes/route");
  let notifications: typeof import("@/app/api/v1/notifications/route");
  let snooze: typeof import("@/app/api/v1/notifications/[id]/snooze/route");
  let readAll: typeof import("@/app/api/v1/notifications/read-all/route");
  const push = vi.fn(async () => 1);

  beforeAll(async () => {
    a = await createTestAccount("reminders");
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.update({ where: { userId: a.userId }, data: { timeZone: "Asia/Kolkata" } });
    engine = await import("./reminders");
    tasks = await import("@/app/api/v1/tasks/route");
    task = await import("@/app/api/v1/tasks/[id]/route");
    events = await import("@/app/api/v1/events/route");
    notes = await import("@/app/api/v1/notes/route");
    notifications = await import("@/app/api/v1/notifications/route");
    snooze = await import("@/app/api/v1/notifications/[id]/snooze/route");
    readAll = await import("@/app/api/v1/notifications/read-all/route");
  });
  afterAll(() => deleteTestAccounts(a));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const post = async (route: { POST: (r: Request, c: any) => Promise<Response> }, path: string, body: unknown) =>
    (await route.POST(a.req(path, { method: "POST", body }), ctx())).json();
  const mine = () => db.reminder.findMany({ where: { userId: a.userId }, orderBy: { fireAt: "asc" } });
  const inbox = async () => (await notifications.GET(a.req("/api/v1/notifications"), ctx())).json();
  const run = (now: Date) => engine.runDueReminders(db, { now, push });

  it("fires a task reminder once, into the notification center and push", async () => {
    const at = new Date(Date.now() + 10 * 60_000);
    const t = await post(tasks, "/api/v1/tasks", { title: "Call the plumber", remindAt: at.toISOString(), dueDate: todayIn("Asia/Kolkata") });
    expect(await mine()).toEqual([expect.objectContaining({ sourceType: "task", sourceId: t.id, fireAt: at })]);

    expect((await run(new Date(at.getTime() - 1000))).fired).toBe(0);
    push.mockClear();
    const result = await run(new Date(at.getTime() + 1000));
    expect(result.fired).toBeGreaterThanOrEqual(1);
    expect(push).toHaveBeenCalledWith(db, a.userId, expect.objectContaining({ title: "Call the plumber", link: `/todo?task=${t.id}` }));
    expect(await mine()).toEqual([]);

    const box = await inbox();
    expect(box.unreadCount).toBe(1);
    expect(box.notifications[0]).toMatchObject({ kind: "reminder", title: "Call the plumber", sourceType: "task", canSnooze: true, read: false });
  });

  it("drops the reminder when the task is completed first", async () => {
    const t = await post(tasks, "/api/v1/tasks", { title: "Water plants", remindAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(await mine()).toHaveLength(1);
    await task.PATCH(a.req(`/api/v1/tasks/${t.id}`, { method: "PATCH", body: { completed: true } }), ctx({ id: t.id }));
    expect(await mine()).toHaveLength(0);
  });

  it("schedules each event offset and moves repeating events to the next occurrence", async () => {
    const start = addDays(todayIn("Asia/Kolkata"), 2);
    const e = await post(events, "/api/v1/events", {
      title: "Yoga",
      allDay: false,
      startDate: start,
      startTime: "07:00",
      endDate: start,
      endTime: "08:00",
      location: "Cubbon Park",
      recurrence: { freq: "daily", interval: 1 },
      reminderMinutes: [60, 1440],
    });
    const rows = await mine();
    expect(rows.map((r) => r.offsetMinutes).sort()).toEqual([1440, 60]);
    const hourBefore = rows.find((r) => r.offsetMinutes === 60)!;
    expect(hourBefore.occurrenceAt.toISOString()).toBe(new Date(`${start}T01:30:00Z`).toISOString()); // 07:00 IST

    await run(new Date(hourBefore.fireAt.getTime() + 1000));
    const moved = (await mine()).find((r) => r.offsetMinutes === 60)!;
    expect(moved.occurrenceAt.getTime() - hourBefore.occurrenceAt.getTime()).toBe(86_400_000);
    const latest = (await inbox()).notifications[0];
    expect(latest).toMatchObject({ title: "Yoga", sourceId: e.id });
    expect(latest.body).toContain("Cubbon Park");
  });

  it("sends no push during quiet hours but still notifies in the app", async () => {
    await db.userSettings.update({ where: { userId: a.userId }, data: { quietHoursStart: "00:00", quietHoursEnd: "23:59" } });
    const at = new Date(Date.now() + 5 * 60_000);
    await post(notes, "/api/v1/notes", { title: "Quiet note", remindAt: at.toISOString() });
    push.mockClear();
    const before = (await inbox()).unreadCount;
    await run(new Date(at.getTime() + 1000));
    expect(push).not.toHaveBeenCalledWith(db, a.userId, expect.anything());
    expect((await inbox()).unreadCount).toBe(before + 1);
    await db.userSettings.update({ where: { userId: a.userId }, data: { quietHoursStart: null, quietHoursEnd: null } });
  });

  it("snoozes from a notification and fires again later", async () => {
    const box = await inbox();
    const target = box.notifications.find((n: { title: string }) => n.title === "Quiet note");
    const res = await snooze.POST(a.req(`/api/v1/notifications/${target.id}/snooze`, { method: "POST", body: { minutes: 10 } }), ctx({ id: target.id }));
    const { snoozedUntil } = await res.json();
    expect(new Date(snoozedUntil).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    const snoozed = (await mine()).find((r) => r.snoozed)!;
    expect(snoozed.offsetMinutes).toBe(engine.SNOOZE_OFFSET);
    await run(new Date(new Date(snoozedUntil).getTime() + 1000));
    expect((await mine()).find((r) => r.snoozed)).toBeUndefined();
    expect((await inbox()).notifications.filter((n: { title: string }) => n.title === "Quiet note")).toHaveLength(2);
    const bad = await snooze.POST(a.req(`/api/v1/notifications/${target.id}/snooze`, { method: "POST", body: { minutes: 1 } }), ctx({ id: target.id }));
    expect(bad.status).toBe(400);
  });

  it("never fires the same reminder twice when runs overlap", async () => {
    const at = new Date(Date.now() + 2 * 60_000);
    await post(tasks, "/api/v1/tasks", { title: "Overlap check", remindAt: at.toISOString() });
    const later = new Date(at.getTime() + 1000);
    await Promise.all([run(later), run(later), run(later)]);
    expect((await inbox()).notifications.filter((n: { title: string }) => n.title === "Overlap check")).toHaveLength(1);
  });

  it("skips reminders whose source has gone", async () => {
    const at = new Date(Date.now() + 60_000);
    const n = await post(notes, "/api/v1/notes", { title: "Gone soon", remindAt: at.toISOString() });
    await db.note.update({ where: { id: n.id }, data: { deletedAt: new Date() } }); // bypasses the API's sync
    const result = await run(new Date(at.getTime() + 1000));
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect((await inbox()).notifications.find((x: { title: string }) => x.title === "Gone soon")).toBeUndefined();
  });

  it("marks everything read", async () => {
    await readAll.POST(a.req("/api/v1/notifications/read-all", { method: "POST" }), ctx());
    expect((await inbox()).unreadCount).toBe(0);
  });

  it("protects the cron endpoint with CRON_SECRET", async () => {
    const route = await import("@/app/api/internal/notifications/run/route");
    process.env.CRON_SECRET = "cron-test-secret";
    const call = (auth?: string) =>
      route.POST(new Request("http://localhost:3000/api/internal/notifications/run", { method: "POST", headers: auth ? { authorization: auth } : {} }));
    try {
      expect((await call()).status).toBe(401);
      expect((await call("Bearer wrong")).status).toBe(401);
      expect((await call("Bearer cron-test-secret")).status).toBe(200);
    } finally {
      delete process.env.CRON_SECRET;
    }
  });
});
