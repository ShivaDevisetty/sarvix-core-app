import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const call = async (h: Handler, req: Request, params: Record<string, string> = {}) => {
  const res = await h(req, ctx(params) as never);
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};
const today = new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!process.env.DATABASE_URL)("Travel and My Journey API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let db: import("@/generated/prisma/client").PrismaClient;
  let t: typeof import("@/app/api/v1/travel/[collection]/route");
  let ti: typeof import("@/app/api/v1/travel/[collection]/[id]/route");
  let summary: typeof import("@/app/api/v1/travel/trips/[id]/summary/route");
  let complete: typeof import("@/app/api/v1/travel/trips/[id]/complete/route");
  let overview: typeof import("@/app/api/v1/travel/overview/route");
  let parse: typeof import("@/app/api/v1/travel/parse-link/route");
  let j: typeof import("@/app/api/v1/journey/[collection]/route");
  let ji: typeof import("@/app/api/v1/journey/[collection]/[id]/route");
  let goal: typeof import("@/app/api/v1/journey/goals/[id]/route");
  let toTask: typeof import("@/app/api/v1/journey/goals/[id]/to-task/route");
  let jOverview: typeof import("@/app/api/v1/journey/overview/route");

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("trip-a"), createTestAccount("trip-b")]);
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.updateMany({ where: { userId: { in: [a.userId, b.userId] } }, data: { timeZone: "UTC" } });
    t = await import("@/app/api/v1/travel/[collection]/route");
    ti = await import("@/app/api/v1/travel/[collection]/[id]/route");
    summary = await import("@/app/api/v1/travel/trips/[id]/summary/route");
    complete = await import("@/app/api/v1/travel/trips/[id]/complete/route");
    overview = await import("@/app/api/v1/travel/overview/route");
    parse = await import("@/app/api/v1/travel/parse-link/route");
    j = await import("@/app/api/v1/journey/[collection]/route");
    ji = await import("@/app/api/v1/journey/[collection]/[id]/route");
    goal = await import("@/app/api/v1/journey/goals/[id]/route");
    toTask = await import("@/app/api/v1/journey/goals/[id]/to-task/route");
    jOverview = await import("@/app/api/v1/journey/overview/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  const post = (acc: TestAccount, collection: string, body: unknown, mod = t) => call(mod.POST, acc.req(`/api/v1/x/${collection}`, { method: "POST", body }), { collection });

  it("plans a trip with places, budget per currency, checklists and Calendar events", async () => {
    const lisbon = await post(a, "places", { kind: "city", name: "Lisbon", country: "PT", lat: 38.72, lng: -9.14, status: "planned" });
    const porto = await post(a, "places", { kind: "city", name: "Porto", country: "PT", status: "wishlist" });
    expect(lisbon.status).toBe(201);
    expect((await post(b, "trips", { name: "x", startDate: today, endDate: today, currency: "EUR", placeIds: [lisbon.body.id] })).status).toBe(404);

    const trip = await post(a, "trips", {
      name: "Portugal",
      startDate: addDays(today, 10),
      endDate: addDays(today, 13),
      currency: "EUR",
      budget: 100_000,
      categoryBudgets: { accommodation: 50_000, food: 20_000 },
      placeIds: [lisbon.body.id, porto.body.id],
      transport: [{ id: "t1", kind: "flight", to: "Lisbon", departDate: addDays(today, 10), departTime: "08:15", reference: "ABC123" }],
      reservations: [{ id: "r1", kind: "hotel", name: "Hotel Alfama", date: addDays(today, 10), endDate: addDays(today, 13) }],
      checklists: [{ id: "c1", name: "Packing", items: [{ id: "i1", text: "Passport" }, { id: "i2", text: "Charger", done: true }] }],
    });
    expect(trip.status).toBe(201);
    expect(trip.body.checklists[0].items[0]).toMatchObject({ done: false, group: "" });
    const id = trip.body.id;
    expect((await post(a, "trips", { name: "Bad", startDate: today, endDate: addDays(today, -1), currency: "EUR" })).status).toBe(400);

    const events = await db.event.findMany({ where: { userId: a.userId, sourceId: { startsWith: id } }, orderBy: { sourceType: "asc" } });
    expect(events.map((e) => [e.sourceType, e.title])).toEqual([
      ["trip", "Trip: Portugal"],
      ["trip_reservation", "Check in: Hotel Alfama"],
      ["trip_transport", "Flight to Lisbon 08:15"],
    ]);
    const tripEvent = events.find((e) => e.sourceType === "trip")!;
    expect(tripEvent.endDate.toISOString().slice(0, 10)).toBe(addDays(today, 13));

    // Removing the flight removes its event.
    await call(ti.PATCH, a.req(`/api/v1/travel/trips/${id}`, { method: "PATCH", body: { transport: [] } }), { collection: "trips", id });
    expect(await db.event.count({ where: { userId: a.userId, sourceType: "trip_transport" } })).toBe(0);

    await post(a, "expenses", { tripId: id, date: addDays(today, 10), category: "accommodation", amount: 45_000, currency: "EUR" });
    await post(a, "expenses", { tripId: id, date: addDays(today, 11), category: "food", amount: 9_000, currency: "EUR", personalShare: 3_000 });
    // AED: the ECB publishes no rate for it, so it stays apart until a rate is added.
    await post(a, "expenses", { tripId: id, date: addDays(today, 11), category: "food", amount: 2_500, currency: "AED" });
    expect((await post(a, "expenses", { tripId: id, date: today, category: "food", amount: 10, currency: "EUR", personalShare: 20 })).status).toBe(400);
    expect((await post(b, "expenses", { tripId: id, date: today, category: "food", amount: 10, currency: "EUR" })).status).toBe(404);

    const s = await call(summary.GET, a.req(`/api/v1/travel/trips/${id}/summary`), { id });
    expect(s.body.budget).toMatchObject({ currency: "EUR", budget: 100_000, spent: 48_000, remaining: 52_000, progress: 48, alert: "none" });
    expect(s.body.budget.byCategory).toEqual([
      { category: "accommodation", planned: 50_000, actual: 45_000 },
      { category: "food", planned: 20_000, actual: 3_000 },
    ]);
    expect(s.body.budget.otherCurrencies).toEqual([{ currency: "AED", spent: 2_500, byCategory: { food: 2_500 } }]);
    expect(s.body.budget.converted).toEqual([]);
    // Four days left from the start: 52,000 / 4
    expect(s.body.budget.dailyAllowance).toBe(13_000);

    await post(a, "expenses", { tripId: id, date: addDays(today, 12), category: "activities", amount: 40_000, currency: "EUR" });
    const alert = await db.notification.findFirst({ where: { userId: a.userId, sourceType: "trip_budget", sourceId: `${id}:near` } });
    expect(alert?.title).toBe("88% of the budget spent: Portugal");
    await post(a, "expenses", { tripId: id, date: addDays(today, 12), category: "activities", amount: 1, currency: "EUR" });
    expect(await db.notification.count({ where: { userId: a.userId, sourceType: "trip_budget" } })).toBe(1);

    // With a rate (here the person's own), the AED expense is converted into EUR and counted.
    await db.manualRate.create({ data: { userId: a.userId, from: "AED", to: "EUR", rate: "0.25", validFrom: new Date(`${today}T00:00:00Z`) } });
    const conv = await call(summary.GET, a.req(`/api/v1/travel/trips/${id}/summary`), { id });
    expect(conv.body.budget.otherCurrencies).toEqual([]);
    expect(conv.body.budget.converted).toEqual([{ currency: "AED", spent: 2_500, inTripCurrency: 625 }]);
    expect(conv.body.budget.spent).toBe(88_001 + 625);

    const ov = await call(overview.GET, a.req("/api/v1/travel/overview"));
    expect(ov.body.upcoming.map((x: { id: string }) => x.id)).toEqual([id]);
    expect(ov.body.stats).toMatchObject({ countries: 0, wishlist: 1 });
  });

  it("completes a trip into visited places and a My Journey milestone", async () => {
    const place = await post(a, "places", { kind: "city", name: "Kyoto", country: "JP", status: "planned" });
    const trip = await post(a, "trips", { name: "Japan", startDate: addDays(today, -10), endDate: addDays(today, -2), currency: "JPY", placeIds: [place.body.id] });
    const done = await call(complete.POST, a.req(`/api/v1/travel/trips/${trip.body.id}/complete`, { method: "POST", body: { markVisited: true, addMilestone: true, today } }), { id: trip.body.id });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "completed" });
    expect(done.body.milestoneId).toBeTruthy();
    const kyoto = await call(ti.GET, a.req(`/api/v1/travel/places/${place.body.id}`), { collection: "places", id: place.body.id });
    expect(kyoto.body).toMatchObject({ status: "visited", visits: [{ start: addDays(today, -10), end: addDays(today, -2), tripId: trip.body.id }] });
    const m = await call(ji.GET, a.req(`/api/v1/journey/milestones/${done.body.milestoneId}`), { collection: "milestones", id: done.body.milestoneId });
    expect(m.body).toMatchObject({ kind: "travel", title: "Japan", country: "JP", source: { type: "trip", id: trip.body.id } });
    // Completing again does not add a second milestone.
    const again = await call(complete.POST, a.req(`/api/v1/travel/trips/${trip.body.id}/complete`, { method: "POST", body: { markVisited: true, addMilestone: true, today } }), { id: trip.body.id });
    expect(again.body.milestoneId).toBe(done.body.milestoneId);
    // The trip stays on the Calendar as a record, with its reminders off.
    const ev = await db.event.findMany({ where: { sourceType: "trip", sourceId: trip.body.id } });
    expect(ev.map((e) => [e.title, e.reminderMinutes])).toEqual([["Trip: Japan", []]]);
  });

  it("reads coordinates from map links", async () => {
    const link = "https://www.google.com/maps/place/Eiffel+Tower/@48.8583701,2.2944813,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d48.8583701!4d2.2944813";
    const res = await call(parse.GET, a.req(`/api/v1/travel/parse-link?url=${encodeURIComponent(link)}`));
    expect(res.body).toEqual({ provider: "google", lat: 48.8583701, lng: 2.2944813, name: "Eiffel Tower" });
  });

  it("turns goal steps into tasks, tracks reschedules and finishing", async () => {
    const g = await post(a, "goals", { category: "fitness", title: "Run a marathon", targetDate: addDays(today, 200), steps: [{ id: "s1", text: "Run a 10k", dueDate: addDays(today, 30) }, { id: "s2", text: "Half marathon" }] }, j);
    expect(g.status).toBe(201);
    const made = await call(toTask.POST, a.req(`/api/v1/journey/goals/${g.body.id}/to-task`, { method: "POST", body: { stepId: "s1" } }), { id: g.body.id });
    expect(made.status).toBe(201);
    const task = await db.task.findFirst({ where: { id: made.body.taskId, userId: a.userId } });
    expect(task).toMatchObject({ title: "Run a 10k", tags: ["journey"] });
    expect(made.body.goal.steps[0].taskId).toBe(made.body.taskId);
    expect((await call(toTask.POST, a.req(`/api/v1/journey/goals/${g.body.id}/to-task`, { method: "POST", body: { stepId: "s1" } }), { id: g.body.id })).status).toBe(409);
    expect((await call(toTask.POST, b.req(`/api/v1/journey/goals/${g.body.id}/to-task`, { method: "POST", body: { stepId: "s2" } }), { id: g.body.id })).status).toBe(404);

    const moved = await call(goal.PATCH, a.req(`/api/v1/journey/goals/${g.body.id}`, { method: "PATCH", body: { targetDate: addDays(today, 300) } }), { id: g.body.id });
    expect(moved.body.reschedules).toHaveLength(1);
    expect(moved.body.reschedules[0]).toMatchObject({ from: addDays(today, 200), to: addDays(today, 300) });

    const finished = await call(goal.PATCH, a.req(`/api/v1/journey/goals/${g.body.id}`, { method: "PATCH", body: { status: "done" } }), { id: g.body.id });
    expect(finished.body.completedAt).toBeTruthy();
    const ms = await call(ji.GET, a.req(`/api/v1/journey/milestones/${finished.body.milestoneId}`), { collection: "milestones", id: finished.body.milestoneId });
    expect(ms.body).toMatchObject({ kind: "fitness", title: "Run a marathon", status: "past", source: { type: "goal", id: g.body.id } });
  });

  it("keeps certification expiry in the Calendar and counts Realm landmarks", async () => {
    const cert = await post(a, "milestones", { kind: "certification", title: "Cloud architect", startDate: addDays(today, -400), expiryDate: addDays(today, 330), remind: true, organisation: "Example Org" }, j);
    expect(cert.status).toBe(201);
    const event = await db.event.findFirst({ where: { sourceType: "certification", sourceId: cert.body.id } });
    expect(event?.title).toBe("Certification expires: Cloud architect");
    await post(a, "milestones", { kind: "career", title: "New role", startDate: addDays(today, 30), status: "future" }, j);
    const ov = await call(jOverview.GET, a.req("/api/v1/journey/overview"));
    expect(ov.body.landmarks).toMatchObject({ academy: 1, harbour: 1, arena: 1, observatory: 1 });
    await call(ji.DELETE, a.req(`/api/v1/journey/milestones/${cert.body.id}`, { method: "DELETE" }), { collection: "milestones", id: cert.body.id });
    expect(await db.event.count({ where: { sourceType: "certification", sourceId: cert.body.id } })).toBe(0);
    expect((await post(a, "reviews", { year: 2026, summary: "A good year" }, j)).status).toBe(201);
    expect((await post(a, "reviews", { year: 2026 }, j)).status).toBe(409);
  });
});
