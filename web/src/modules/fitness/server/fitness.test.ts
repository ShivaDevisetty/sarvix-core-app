import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const call = async (h: Handler, req: Request, params: Record<string, string> = {}) => {
  const res = await h(req, ctx(params) as never);
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};

const today = new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!process.env.DATABASE_URL)("Fitness API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let r: {
    list: typeof import("@/app/api/v1/fitness/[collection]/route");
    item: typeof import("@/app/api/v1/fitness/[collection]/[id]/route");
    profile: typeof import("@/app/api/v1/fitness/profile/route");
    plan: typeof import("@/app/api/v1/fitness/plan/route");
    overview: typeof import("@/app/api/v1/fitness/overview/route");
    insights: typeof import("@/app/api/v1/fitness/insights/route");
    search: typeof import("@/app/api/v1/fitness/foods/search/route");
    barcode: typeof import("@/app/api/v1/fitness/foods/barcode/[code]/route");
    favorite: typeof import("@/app/api/v1/fitness/foods/[id]/favorite/route");
    mine: typeof import("@/app/api/v1/fitness/foods/mine/route");
    copy: typeof import("@/app/api/v1/fitness/food-entries/copy/route");
    sync: typeof import("@/app/api/v1/fitness/health/sync/route");
    connections: typeof import("@/app/api/v1/fitness/health/connections/route");
    exportRoute: typeof import("@/app/api/v1/fitness/export/route");
    data: typeof import("@/app/api/v1/fitness/data/route");
    calEvent: typeof import("@/app/api/v1/events/[id]/route");
  };
  let db: import("@/generated/prisma/client").PrismaClient;

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("fit-a"), createTestAccount("fit-b")]);
    db = (await import("@/server/db")).requireDb();
    // Settings use UTC so "today" matches the test's clock.
    await db.food.deleteMany({ where: { userId: null, externalId: { in: ["3017620422003", "5000000000017", "1"] } } });
    await db.userSettings.updateMany({ where: { userId: { in: [a.userId, b.userId] } }, data: { timeZone: "UTC" } });
    r = {
      list: await import("@/app/api/v1/fitness/[collection]/route"),
      item: await import("@/app/api/v1/fitness/[collection]/[id]/route"),
      profile: await import("@/app/api/v1/fitness/profile/route"),
      plan: await import("@/app/api/v1/fitness/plan/route"),
      overview: await import("@/app/api/v1/fitness/overview/route"),
      insights: await import("@/app/api/v1/fitness/insights/route"),
      search: await import("@/app/api/v1/fitness/foods/search/route"),
      barcode: await import("@/app/api/v1/fitness/foods/barcode/[code]/route"),
      favorite: await import("@/app/api/v1/fitness/foods/[id]/favorite/route"),
      mine: await import("@/app/api/v1/fitness/foods/mine/route"),
      copy: await import("@/app/api/v1/fitness/food-entries/copy/route"),
      sync: await import("@/app/api/v1/fitness/health/sync/route"),
      connections: await import("@/app/api/v1/fitness/health/connections/route"),
      exportRoute: await import("@/app/api/v1/fitness/export/route"),
      data: await import("@/app/api/v1/fitness/data/route"),
      calEvent: await import("@/app/api/v1/events/[id]/route"),
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  afterAll(() => deleteTestAccounts(a, b));

  it("keeps each account's records to itself", async () => {
    const created = await call(r.list.POST, a.req("/api/v1/fitness/body", { method: "POST", body: { date: today, weightKg: 80.5, measurements: { waist: 84 } } }), { collection: "body" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ weightKg: 80.5, source: "manual", measurements: { waist: 84 } });
    const id = created.body.id;
    expect((await call(r.item.GET, b.req(`/api/v1/fitness/body/${id}`), { collection: "body", id })).status).toBe(404);
    expect((await call(r.item.PATCH, b.req(`/api/v1/fitness/body/${id}`, { method: "PATCH", body: { weightKg: 1 } }), { collection: "body", id })).status).toBe(404);
    expect((await call(r.item.DELETE, b.req(`/api/v1/fitness/body/${id}`, { method: "DELETE" }), { collection: "body", id })).status).toBe(404);
    expect((await call(r.list.GET, b.req("/api/v1/fitness/body"), { collection: "body" })).body.items).toEqual([]);
    const patched = await call(r.item.PATCH, a.req(`/api/v1/fitness/body/${id}`, { method: "PATCH", body: { weightKg: 80 } }), { collection: "body", id });
    expect(patched.body).toMatchObject({ weightKg: 80, measurements: { waist: 84 } });
    expect((await call(r.list.GET, a.req("/api/v1/fitness/nothing"), { collection: "nothing" })).status).toBe(404);
  });

  it("works out a recipe's nutrition and snapshots what was logged", async () => {
    const recipe = await call(r.list.POST, a.req("/api/v1/fitness/foods", {
      method: "POST",
      body: {
        name: "Overnight oats",
        per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 },
        ingredients: [
          { foodId: "x", name: "Oats", grams: 50, per100: { kcal: 380, protein: 13, carbs: 60, fat: 7, fiber: 10 } },
          { foodId: "y", name: "Milk", grams: 150, per100: { kcal: 60, protein: 3.4, carbs: 4.8, fat: 3, fiber: 0 } },
        ],
      },
    }), { collection: "foods" });
    expect(recipe.status).toBe(201);
    // (190 + 90) kcal over 200 g = 140 per 100 g
    expect(recipe.body.per100).toMatchObject({ kcal: 140, protein: 5.8 });
    expect(recipe.body).toMatchObject({ source: "user", mine: true });

    const entry = await call(r.list.POST, a.req("/api/v1/fitness/food-entries", {
      method: "POST",
      body: { date: today, meal: "breakfast", foodId: recipe.body.id, name: "Overnight oats", quantity: 200, unit: "g", grams: 200, nutrients: { kcal: 280, protein: 11.6, carbs: 37.2, fat: 8, fiber: 5 } },
    }), { collection: "food-entries" });
    expect(entry.status).toBe(201);
    // Changing the food later leaves the logged entry as it was.
    await call(r.item.PATCH, a.req(`/api/v1/fitness/foods/${recipe.body.id}`, { method: "PATCH", body: { per100: { kcal: 999, protein: 1, carbs: 1, fat: 1 }, ingredients: null } }), { collection: "foods", id: recipe.body.id });
    const after = await call(r.item.GET, a.req(`/api/v1/fitness/food-entries/${entry.body.id}`), { collection: "food-entries", id: entry.body.id });
    expect(after.body.nutrients.kcal).toBe(280);

    const copied = await call(r.copy.POST, a.req("/api/v1/fitness/food-entries/copy", { method: "POST", body: { from: today, to: addDays(today, 1), meal: "breakfast" } }));
    expect(copied.status).toBe(201);
    expect(copied.body.entries).toHaveLength(1);
    expect(copied.body.entries[0]).toMatchObject({ date: addDays(today, 1), meal: "breakfast", nutrients: { kcal: 280 } });

    const fav = await call(r.favorite.PUT, a.req(`/api/v1/fitness/foods/${recipe.body.id}/favorite`, { method: "PUT" }), { id: recipe.body.id });
    expect(fav.body).toEqual({ favorite: true });
    const mine = await call(r.mine.GET, a.req("/api/v1/fitness/foods/mine"));
    expect(mine.body.favorites.map((f: { id: string }) => f.id)).toEqual([recipe.body.id]);
    expect(mine.body.recent.map((f: { id: string }) => f.id)).toContain(recipe.body.id);
    expect((await call(r.favorite.PUT, b.req(`/api/v1/fitness/foods/${recipe.body.id}/favorite`, { method: "PUT" }), { id: recipe.body.id })).status).toBe(404);
  });

  it("searches public food data without a USDA key, and caches barcodes", async () => {
    const urls: string[] = [];
    vi.stubEnv("USDA_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/api/v2/product/")) return Response.json({ status: 1, product: { code: "3017620422003", product_name: "Hazelnut spread", brands: "Brand", nutriments: { "energy-kcal_100g": 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9, sodium_100g: 0.041 }, serving_quantity: 15, serving_size: "15 g" } });
      return Response.json({ products: [{ code: "5000000000017", product_name: "Zebrafruit yoghurt", brands: "Dairy Co", nutriments: { "energy-kcal_100g": 95, proteins_100g: 4, carbohydrates_100g: 12, fat_100g: 3 } }, { code: "1", product_name: "No energy value" }] });
    }));
    const found = await call(r.search.GET, a.req("/api/v1/fitness/foods/search?q=zebrafruit"));
    expect(found.status).toBe(200);
    expect(found.body.foods.map((f: { name: string }) => f.name)).toEqual(["Zebrafruit yoghurt"]);
    expect(found.body.foods[0]).toMatchObject({ source: "off", mine: false, attribution: "Open Food Facts (ODbL)", per100: { kcal: 95 } });
    expect(found.body.sources).toEqual([{ source: "off", ok: true }]);
    expect(urls.some((u) => u.includes("nal.usda.gov"))).toBe(false);
    expect(urls[0]).not.toContain(a.email);

    const scan = await call(r.barcode.GET, a.req("/api/v1/fitness/foods/barcode/3017620422003"), { code: "3017620422003" });
    expect(scan.body).toMatchObject({ name: "Hazelnut spread", barcode: "3017620422003", per100: { kcal: 539, sodiumMg: 41 }, servings: [{ label: "15 g", grams: 15 }] });
    const calls = urls.length;
    const again = await call(r.barcode.GET, b.req("/api/v1/fitness/foods/barcode/3017620422003"), { code: "3017620422003" });
    expect(again.body.id).toBe(scan.body.id);
    expect(urls.length).toBe(calls);
    expect((await call(r.barcode.GET, a.req("/api/v1/fitness/foods/barcode/abc"), { code: "abc" })).status).toBe(400);
  });

  it("reports a failing source and keeps going", async () => {
    vi.stubEnv("USDA_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("nal.usda.gov")) return Response.json({ foods: [{ fdcId: 1, description: "QUINCE, RAW", foodNutrients: [{ nutrientNumber: "208", value: 57, unitName: "KCAL" }, { nutrientNumber: "203", value: 0.4 }] }] });
      return new Response("busy", { status: 503 });
    }));
    const found = await call(r.search.GET, a.req("/api/v1/fitness/foods/search?q=quince"));
    expect(found.body.sources).toEqual([{ source: "off", ok: false }, { source: "usda", ok: true }]);
    expect(found.body.foods[0]).toMatchObject({ name: "Quince, raw", state: "raw", source: "usda" });
  });

  it("never counts steps twice and lets manual entries win", async () => {
    const date = addDays(today, -1);
    await call(r.sync.POST, a.req("/api/v1/fitness/health/sync", {
      method: "POST",
      body: { deviceId: "phone-1", platform: "apple_health", types: ["steps", "sleep"], days: [{ date, steps: 9000, sleepMin: 420 }], body: [{ date, weightKg: 79.4 }], workouts: [] },
    }));
    await call(r.sync.POST, a.req("/api/v1/fitness/health/sync", {
      method: "POST",
      body: { deviceId: "phone-2", platform: "health_connect", types: ["steps"], days: [{ date, steps: 8700, restingHr: 58 }], body: [], workouts: [] },
    }));
    let ov = await call(r.overview.GET, a.req(`/api/v1/fitness/overview?date=${date}`));
    expect(ov.body.today).toMatchObject({ steps: 9000, sleepMin: 420, restingHr: 58 });
    await call(r.profile.PATCH, a.req("/api/v1/fitness/profile", { method: "PATCH", body: { sourcePriority: ["health_connect", "apple_health"] } }));
    ov = await call(r.overview.GET, a.req(`/api/v1/fitness/overview?date=${date}`));
    expect(ov.body.today.steps).toBe(8700);
    await call(r.list.POST, a.req("/api/v1/fitness/activity", { method: "POST", body: { date, steps: 10000 } }), { collection: "activity" });
    ov = await call(r.overview.GET, a.req(`/api/v1/fitness/overview?date=${date}`));
    expect(ov.body.today.steps).toBe(10000);
    expect((await call(r.list.POST, a.req("/api/v1/fitness/activity", { method: "POST", body: { date, steps: 1 } }), { collection: "activity" })).status).toBe(409);
    const conns = await call(r.connections.GET, a.req("/api/v1/fitness/health/connections"));
    expect(conns.body.connections).toHaveLength(2);
  });

  it("imports health workouts once and skips ones logged by hand", async () => {
    const date = addDays(today, -2);
    const start = `${date}T07:00:00.000Z`;
    await call(r.list.POST, a.req("/api/v1/fitness/workouts", { method: "POST", body: { date, name: "Morning run", status: "completed", startedAt: `${date}T07:05:00.000Z`, endedAt: `${date}T07:40:00.000Z`, cardio: "run" } }), { collection: "workouts" });
    const body = {
      deviceId: "phone-1",
      platform: "apple_health",
      types: ["steps"],
      days: [],
      body: [],
      workouts: [
        { externalId: "w1", date, name: "Run", cardio: "run", startedAt: start, endedAt: `${date}T07:35:00.000Z`, distanceM: 5000 },
        { externalId: "w2", date, name: "Ride", cardio: "cycle", startedAt: `${date}T18:00:00.000Z`, endedAt: `${date}T19:00:00.000Z` },
      ],
    };
    expect((await call(r.sync.POST, a.req("/api/v1/fitness/health/sync", { method: "POST", body }))).body.workouts).toBe(1);
    expect((await call(r.sync.POST, a.req("/api/v1/fitness/health/sync", { method: "POST", body }))).body.workouts).toBe(0);
    const list = await call(r.list.GET, a.req(`/api/v1/fitness/workouts?from=${date}&to=${date}`), { collection: "workouts" });
    expect(list.body.items.map((w: { name: string }) => w.name).sort()).toEqual(["Morning run", "Ride"]);
  });

  it("finds personal records and training volume per muscle", async () => {
    const date = addDays(today, -3);
    await call(r.list.POST, a.req("/api/v1/fitness/workouts", {
      method: "POST",
      body: {
        date,
        name: "Push",
        status: "completed",
        startedAt: `${date}T10:00:00.000Z`,
        endedAt: `${date}T11:00:00.000Z`,
        pausedSec: 600,
        exercises: [{ exerciseId: "bench_press", name: "Barbell bench press", sets: [{ reps: 5, weightKg: 100, done: true }, { reps: 10, weightKg: 80, done: true }, { reps: 5, weightKg: 200, done: false }] }],
      },
    }), { collection: "workouts" });
    const res = await call(r.insights.GET, a.req(`/api/v1/fitness/insights?from=${date}&to=${date}`));
    expect(res.status).toBe(200);
    // bench press works chest, triceps and shoulders: 500 + 800 kg each
    expect(res.body.volumeByMuscle).toMatchObject({ chest: 1300, triceps: 1300, shoulders: 1300 });
    // 80 × (1 + 10/30) = 106.7 beats 100 × (1 + 5/30) = 116.7? No: 116.7 wins.
    expect(res.body.records[0]).toMatchObject({ exerciseId: "bench_press", weightKg: 100, reps: 5, estimated1rm: 116.7 });
    expect(res.body.workouts).toMatchObject({ completed: 1, minutes: 50 });
    expect((await call(r.insights.GET, a.req(`/api/v1/fitness/insights?from=${today}&to=${date}`))).status).toBe(400);
  });

  it("plans workouts from the weekly plan, as read-only Calendar events", async () => {
    const routine = await call(r.list.POST, a.req("/api/v1/fitness/routines", {
      method: "POST",
      body: { name: "Legs", exercises: [{ exerciseId: "back_squat", sets: [{ reps: 5, weightKg: 100 }, { reps: 5, weightKg: 100 }] }] },
    }), { collection: "routines" });
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    expect((await call(r.plan.PUT, a.req("/api/v1/fitness/plan", { method: "PUT", body: { days: [{ weekday, routineId: routine.body.id, rest: false }], repeat: true } }))).status).toBe(200);
    const ov = await call(r.overview.GET, a.req("/api/v1/fitness/overview"));
    expect(ov.body.todayWorkout).toMatchObject({ name: "Legs", status: "planned", source: "plan", date: today });
    expect(ov.body.todayWorkout.exercises[0]).toMatchObject({ exerciseId: "back_squat", name: "Barbell back squat".replace("Barbell back", "Back"), sets: [{ reps: 5, done: false }, { reps: 5, done: false }] });
    const sessionId = ov.body.todayWorkout.id;
    const event = await db.event.findFirst({ where: { userId: a.userId, sourceType: "workout", sourceId: sessionId } });
    expect(event?.title).toBe("Workout: Legs");
    expect((await call(r.calEvent.DELETE, a.req(`/api/v1/events/${event!.id}`, { method: "DELETE" }), { id: event!.id })).status).toBe(409);

    // Skipping removes the event, and the plan does not bring the session back.
    await call(r.item.PATCH, a.req(`/api/v1/fitness/workouts/${sessionId}`, { method: "PATCH", body: { status: "skipped" } }), { collection: "workouts", id: sessionId });
    expect(await db.event.findFirst({ where: { sourceType: "workout", sourceId: sessionId } })).toBeNull();
    const again = await call(r.overview.GET, a.req("/api/v1/fitness/overview"));
    expect(again.body.todayWorkout).toMatchObject({ id: sessionId, status: "skipped" });
    const twoWeeks = await call(r.list.GET, a.req(`/api/v1/fitness/workouts?from=${today}&to=${addDays(today, 13)}`), { collection: "workouts" });
    expect(twoWeeks.body.items.filter((w: { source: string }) => w.source === "plan")).toHaveLength(2);
  });

  it("keeps a report's next due date in the Calendar", async () => {
    const due = addDays(today, 90);
    const report = await call(r.list.POST, a.req("/api/v1/fitness/reports", {
      method: "POST",
      body: { kind: "blood", title: "Annual bloods", date: today, nextDue: due, markers: [{ name: "HbA1c", value: 5.4, unit: "%", low: 4, high: 5.6 }] },
    }), { collection: "reports" });
    expect(report.status).toBe(201);
    const event = await db.event.findFirst({ where: { userId: a.userId, sourceType: "health_report", sourceId: report.body.id } });
    // The title names the kind of test, never the person's report title or results.
    expect(event).toMatchObject({ title: "Blood test due", reminderMinutes: [0, 1440, 20160] });
    await call(r.profile.PATCH, a.req("/api/v1/fitness/profile", { method: "PATCH", body: { reportReminders: false } }));
    expect(await db.event.findFirst({ where: { sourceType: "health_report", sourceId: report.body.id } })).toBeNull();
    await call(r.profile.PATCH, a.req("/api/v1/fitness/profile", { method: "PATCH", body: { reportReminders: true } }));
    await call(r.item.DELETE, a.req(`/api/v1/fitness/reports/${report.body.id}`, { method: "DELETE" }), { collection: "reports", id: report.body.id });
    expect(await db.event.findFirst({ where: { sourceType: "health_report", sourceId: report.body.id } })).toBeNull();
  });

  it("exports and deletes data by type", async () => {
    const exp = await r.exportRoute.GET(a.req("/api/v1/fitness/export?types=body"), ctx());
    const json = await exp.json();
    expect(json.body.length).toBeGreaterThan(0);
    expect(json.reports).toBeUndefined();
    const csv = await (await r.exportRoute.GET(a.req("/api/v1/fitness/export?csv=body"), ctx())).text();
    expect(csv.split("\n")[0]).toContain("weightKg");
    expect((await call(r.data.DELETE, a.req("/api/v1/fitness/data?types=body", { method: "DELETE" }))).status).toBe(204);
    expect((await call(r.list.GET, a.req("/api/v1/fitness/body"), { collection: "body" })).body.items).toEqual([]);
    expect((await call(r.list.GET, a.req("/api/v1/fitness/workouts"), { collection: "workouts" })).body.items.length).toBeGreaterThan(0);
    expect((await call(r.data.DELETE, a.req("/api/v1/fitness/data", { method: "DELETE" }))).status).toBe(400);
  });
});
