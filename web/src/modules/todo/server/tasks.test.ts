import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/time";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type T = { id: string; title: string; [k: string]: unknown };

describe.skipIf(!process.env.DATABASE_URL)("to-do API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let list: typeof import("@/app/api/v1/tasks/route");
  let one: typeof import("@/app/api/v1/tasks/[id]/route");
  let bulk: typeof import("@/app/api/v1/tasks/bulk/route");
  let restore: typeof import("@/app/api/v1/tasks/[id]/restore/route");
  let duplicate: typeof import("@/app/api/v1/tasks/[id]/duplicate/route");
  const today = () => todayIn("Asia/Kolkata");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("todo-a"), createTestAccount("todo-b")]);
    const { requireDb } = await import("@/server/db");
    await requireDb().userSettings.update({ where: { userId: a.userId }, data: { timeZone: "Asia/Kolkata" } });
    list = await import("@/app/api/v1/tasks/route");
    one = await import("@/app/api/v1/tasks/[id]/route");
    bulk = await import("@/app/api/v1/tasks/bulk/route");
    restore = await import("@/app/api/v1/tasks/[id]/restore/route");
    duplicate = await import("@/app/api/v1/tasks/[id]/duplicate/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  const create = async (body: Record<string, unknown>, acc = a): Promise<T> => {
    const res = await list.POST(acc.req("/api/v1/tasks", { method: "POST", body }), ctx());
    expect(res.status, await res.clone().text()).toBe(201);
    return res.json();
  };
  const patch = async (id: string, body: Record<string, unknown>, acc = a) => one.PATCH(acc.req(`/api/v1/tasks/${id}`, { method: "PATCH", body }), ctx({ id }));
  const view = async (v: string, acc = a) => (await list.GET(acc.req(`/api/v1/tasks?view=${v}`), ctx())).json();
  const ids = (body: { tasks: T[] }) => body.tasks.map((t) => t.title);

  it("sorts tasks into Inbox, Today, Overdue, Upcoming and My Day", async () => {
    await create({ title: "Inbox item" });
    await create({ title: "Due today", dueDate: today(), priority: "high" });
    await create({ title: "Late", dueDate: addDays(today(), -2) });
    await create({ title: "Later", dueDate: addDays(today(), 3) });
    await create({ title: "Focus", inMyDay: true });

    expect(ids(await view("inbox"))).toEqual(expect.arrayContaining(["Inbox item", "Focus"]));
    expect(ids(await view("today"))).toEqual(["Late", "Due today"]);
    const overdue = await view("overdue");
    expect(ids(overdue)).toEqual(["Late"]);
    expect(overdue.tasks[0].overdue).toBe(true);
    expect(ids(await view("upcoming"))).toEqual(["Later"]);
    const myDay = await view("myday");
    expect(ids(myDay)).toEqual(["Focus"]);
    expect(myDay.tasks[0].inMyDay).toBe(true);
    expect(myDay.counts).toMatchObject({ overdue: 1, upcoming: 1, myday: 1 });
    expect(myDay.today).toBe(today());
  });

  it("validates dates and input", async () => {
    for (const body of [
      { title: "" },
      { title: "x", dueDate: "2026-02-30" },
      { title: "x", dueTime: "25:00" },
      { title: "x", priority: "critical" },
      { title: "x", startDate: "2026-12-10", dueDate: "2026-12-09" },
      { title: "x", recurrence: { freq: "daily", interval: 1 } },
    ]) {
      const res = await list.POST(a.req("/api/v1/tasks", { method: "POST", body }), ctx());
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("keeps subtasks under their parent, one level deep", async () => {
    const parent = await create({ title: "Pack for Goa" });
    await create({ title: "Sunscreen", parentId: parent.id });
    const sub = await create({ title: "Charger", parentId: parent.id });
    const got = await (await one.GET(a.req(`/api/v1/tasks/${parent.id}`), ctx({ id: parent.id }))).json();
    expect(got.subtasks.map((s: T) => s.title)).toEqual(["Sunscreen", "Charger"]);
    const nested = await list.POST(a.req("/api/v1/tasks", { method: "POST", body: { title: "x", parentId: sub.id } }), ctx());
    expect(nested.status).toBe(400);
    expect(ids(await view("all"))).not.toContain("Charger");
  });

  it("completing a repeating task creates the next one, shifted", async () => {
    const due = today();
    const task = await create({
      title: "Pay rent",
      dueDate: due,
      dueTime: "10:00",
      recurrence: { freq: "monthly", interval: 1, count: 2 },
      remindAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    await create({ title: "Bank slip", parentId: task.id });
    const done = await (await patch(task.id, { completed: true })).json();
    expect(done.completedAt).not.toBeNull();
    expect(done.recurrence).toBeNull();

    const next = (await view("upcoming")).tasks.find((t: T) => t.title === "Pay rent");
    expect(next).toBeDefined();
    expect(next.dueTime).toBe("10:00");
    expect(next.recurrence).toMatchObject({ freq: "monthly", count: 1 });
    expect(next.subtasks.map((s: T) => s.title)).toEqual(["Bank slip"]);
    expect(next.dueDate > due).toBe(true);
    expect(new Date(next.remindAt).getTime() - Date.now()).toBeGreaterThan(20 * 86_400_000);

    // count reached: no further copy
    await patch(next.id, { completed: true });
    expect((await view("all")).tasks.filter((t: T) => t.title === "Pay rent")).toHaveLength(0);
  });

  it("bulk actions, duplicate, delete and restore", async () => {
    const x = await create({ title: "Bulk one" });
    const y = await create({ title: "Bulk two" });
    let res = await bulk.POST(a.req("/api/v1/tasks/bulk", { method: "POST", body: { ids: [x.id, y.id], action: "setPriority", priority: "urgent" } }), ctx());
    expect(await res.json()).toEqual({ updated: 2 });
    res = await bulk.POST(a.req("/api/v1/tasks/bulk", { method: "POST", body: { ids: [x.id, y.id], action: "complete" } }), ctx());
    expect(ids(await view("completed"))).toEqual(expect.arrayContaining(["Bulk one", "Bulk two"]));

    const copy = await (await duplicate.POST(a.req(`/api/v1/tasks/${x.id}/duplicate`, { method: "POST" }), ctx({ id: x.id }))).json();
    expect(copy).toMatchObject({ title: "Bulk one (copy)", completedAt: null, priority: "urgent" });

    await one.DELETE(a.req(`/api/v1/tasks/${copy.id}`, { method: "DELETE" }), ctx({ id: copy.id }));
    expect(ids(await view("deleted"))).toContain("Bulk one (copy)");
    await restore.POST(a.req(`/api/v1/tasks/${copy.id}/restore`, { method: "POST" }), ctx({ id: copy.id }));
    expect(ids(await view("deleted"))).not.toContain("Bulk one (copy)");
  });

  it("keeps accounts apart", async () => {
    const task = await create({ title: "Mine" });
    expect((await one.GET(b.req(`/api/v1/tasks/${task.id}`), ctx({ id: task.id }))).status).toBe(404);
    expect((await patch(task.id, { title: "x" }, b)).status).toBe(404);
    const res = await bulk.POST(b.req("/api/v1/tasks/bulk", { method: "POST", body: { ids: [task.id], action: "delete" } }), ctx());
    expect(res.status).toBe(404);
    const sub = await list.POST(b.req("/api/v1/tasks", { method: "POST", body: { title: "x", parentId: task.id } }), ctx());
    expect(sub.status).toBe(404);
  });
});
