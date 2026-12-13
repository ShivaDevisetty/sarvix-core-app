import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/lib/time";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

describe.skipIf(!process.env.DATABASE_URL)("home and search", () => {
  let a: TestAccount;
  let b: TestAccount;
  let home: typeof import("@/app/api/v1/home/route");
  let search: typeof import("@/app/api/v1/search/route");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("home-a"), createTestAccount("home-b")]);
    home = await import("@/app/api/v1/home/route");
    search = await import("@/app/api/v1/search/route");
    const today = todayIn("UTC");
    const post = async (path: string, body: unknown) => {
      const mod = await import(`@/app/api/v1/${path}/route`);
      const res = await mod.POST(a.req(`/api/v1/${path}`, { method: "POST", body }), ctx());
      if (res.status !== 201) throw new Error(await res.text());
    };
    await post("tasks", { title: "Renew car insurance", dueDate: today, notes: "Policy with ACKO" });
    await post("tasks", { title: "Old overdue", dueDate: addDays(today, -3) });
    await post("tasks", { title: "Plan the week", inMyDay: true });
    await post("notes", { title: "Insurance numbers", body: "Car policy ends in March", pinned: true });
    await post("events", { title: "Insurance call", allDay: true, startDate: today, endDate: today, location: "Phone" });
  });
  afterAll(() => deleteTestAccounts(a, b));

  it("summarises today", async () => {
    const body = await (await home.GET(a.req("/api/v1/home"), ctx())).json();
    expect(body.today).toBe(todayIn("UTC"));
    expect(body.dueToday.map((t: { title: string }) => t.title)).toEqual(["Renew car insurance"]);
    expect(body.overdueCount).toBe(1);
    expect(body.myDay.map((t: { title: string }) => t.title)).toEqual(["Plan the week"]);
    expect(body.pinnedNotes.map((n: { title: string }) => n.title)).toEqual(["Insurance numbers"]);
    expect(body.events.map((e: { title: string }) => e.title)).toEqual(["Insurance call"]);
  });

  it("searches across notes, tasks and events", async () => {
    const body = await (await search.GET(a.req("/api/v1/search?q=insurance"), ctx())).json();
    expect(body.hits.map((h: { type: string; title: string }) => `${h.type}:${h.title}`).sort()).toEqual([
      "event:Insurance call",
      "note:Insurance numbers",
      "task:Renew car insurance",
    ]);
    const acko = await (await search.GET(a.req("/api/v1/search?q=acko"), ctx())).json();
    expect(acko.hits[0]).toMatchObject({ type: "task", snippet: "Policy with ACKO" });
    expect((await (await search.GET(a.req("/api/v1/search?q=i"), ctx())).json()).hits).toEqual([]);
    expect((await (await search.GET(b.req("/api/v1/search?q=insurance"), ctx())).json()).hits).toEqual([]);
  });
});
