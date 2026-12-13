import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  ActivityInput,
  BodyEntryInput,
  DEFAULT_PROFILE,
  DietPeriodInput,
  ExerciseInput,
  FitnessProfile,
  FoodEntryInput,
  FoodInput,
  HealthReportInput,
  type DaySummary,
  type Food,
  type HealthSyncRequest,
  type Insights,
  type Nutrients,
  type Targets,
  RoutineInput,
  SavedMealInput,
  WaterInput,
  WeeklyPlan,
  WorkoutInput,
} from "@/contract/fitness";
import { syncManagedEvent } from "@/modules/calendar/server/events";
import { addDays, dateToDb, dbToDate, weekdayOf } from "@/lib/time";
import { HttpError, notFound } from "@/server/api";
import { type Collection, type Row, createRecord, d, listRecords, readPrefs, toRecord, userToday, writePrefs } from "@/server/records";

export { userToday };
import { EXERCISE_LIBRARY } from "../exercises.g";
import { estimated1rm, mergeDay, recipePer100, setVolume, sumNutrients, weekStart, ZERO } from "../logic";
import { FOOD_SOURCES, type ProviderFood } from "./food-sources";

type Db = PrismaClient;

// --- Preferences ----------------------------------------------------------------------

export const getProfile = (db: Db, userId: string) => readPrefs(db, userId, "fitness", FitnessProfile, DEFAULT_PROFILE);

export async function updateProfile(db: Db, userId: string, patch: unknown) {
  const profile = await writePrefs(db, userId, "fitness", FitnessProfile, DEFAULT_PROFILE, patch);
  await resyncEvents(db, userId, profile);
  return profile;
}

const EMPTY_PLAN: WeeklyPlan = { days: [], repeat: true };
export const getPlan = (db: Db, userId: string) => readPrefs(db, userId, "fitness_plan", WeeklyPlan, EMPTY_PLAN);

export async function updatePlan(db: Db, userId: string, body: unknown) {
  const plan = await writePrefs(db, userId, "fitness_plan", WeeklyPlan, EMPTY_PLAN, body);
  const routineIds = plan.days.map((day) => day.routineId).filter((id): id is string => Boolean(id));
  if (routineIds.length && (await db.workoutRoutine.count({ where: { userId, id: { in: routineIds } } })) !== new Set(routineIds).size) throw notFound("Routine");
  // Planned sessions not yet started follow the new plan.
  const today = await userToday(db, userId);
  const stale = await db.workoutSession.findMany({ where: { userId, status: "planned", date: { gte: dateToDb(today) }, source: "plan" } });
  for (const s of stale) {
    await db.workoutSession.delete({ where: { id: s.id } });
    await syncManagedEvent(db, userId, { type: "workout", id: s.id }, null);
  }
  await ensurePlannedSessions(db, userId, today);
  return plan;
}


// --- Collections ------------------------------------------------------------------------

async function syncWorkoutEvent(db: Db, userId: string, w: { id: string; date: string; name: string; status: string }, profile?: FitnessProfile) {
  const p = profile ?? (await getProfile(db, userId));
  await syncManagedEvent(db, userId, { type: "workout", id: w.id }, p.workoutReminders && w.status === "planned" ? { title: `Workout: ${w.name}`, date: w.date, reminderDays: [0], color: "green" } : null);
}

const REPORT_NAMES = { dexa: "DEXA scan", blood: "Blood test", general: "Health check", medical: "Medical check-up" } as const;
async function syncReportEvent(db: Db, userId: string, r: { id: string; kind: keyof typeof REPORT_NAMES; nextDue?: string | null; reminderDays: number[] }, profile?: FitnessProfile) {
  const p = profile ?? (await getProfile(db, userId));
  await syncManagedEvent(db, userId, { type: "health_report", id: r.id }, p.reportReminders && r.nextDue ? { title: `${REPORT_NAMES[r.kind]} due`, date: r.nextDue, reminderDays: [...r.reminderDays, 0], color: "teal" } : null);
}

async function resyncEvents(db: Db, userId: string, profile: FitnessProfile) {
  const today = await userToday(db, userId);
  for (const row of await db.workoutSession.findMany({ where: { userId, date: { gte: dateToDb(today) } } }))
    await syncWorkoutEvent(db, userId, { id: row.id, ...(row.data as { name: string }), date: dbToDate(row.date), status: row.status }, profile);
  for (const row of await db.healthReport.findMany({ where: { userId } })) await syncReportEvent(db, userId, toRecord(FITNESS.reports as Collection<typeof HealthReportInput>, row as unknown as Row), profile);
}

const orderDate = (col: string) => [{ [col]: "desc" as const }, { createdAt: "desc" as const }];

export const FITNESS = {
  exercises: { model: "fitnessExercise", path: "exercises", name: "Exercise", input: ExerciseInput, columns: (i) => ({ name: i.name }), orderBy: [{ name: "asc" }], extra: () => ({ custom: true }), limit: 1000 } satisfies Collection<typeof ExerciseInput>,
  routines: {
    model: "workoutRoutine",
    path: "routines",
    name: "Routine",
    input: RoutineInput,
    columns: (i) => ({ name: i.name }),
    orderBy: [{ name: "asc" }],
    limit: 500,
    afterDelete: async (db, userId, id) => {
      const plan = await getPlan(db, userId);
      if (plan.days.some((day) => day.routineId === id)) await updatePlan(db, userId, { ...plan, days: plan.days.map((day) => (day.routineId === id ? { ...day, routineId: null } : day)) });
    },
  } satisfies Collection<typeof RoutineInput>,
  workouts: {
    model: "workoutSession",
    path: "workouts",
    name: "Workout",
    input: WorkoutInput,
    columns: (i) => ({ date: d(i.date), status: i.status, routineId: i.routineId ?? null, source: i.source, externalId: i.externalId ?? null }),
    dateColumn: "date",
    orderBy: orderDate("date"),
    check: async (db, userId, i) => {
      if (i.routineId && !(await db.workoutRoutine.findFirst({ where: { id: i.routineId, userId } }))) throw notFound("Routine");
      if (i.endedAt && i.startedAt && i.endedAt < i.startedAt) throw new HttpError(400, "invalid_range", "The workout ends before it starts");
    },
    afterWrite: (db, userId, w) => syncWorkoutEvent(db, userId, w as never),
    afterDelete: (db, userId, id) => syncManagedEvent(db, userId, { type: "workout", id }, null),
  } satisfies Collection<typeof WorkoutInput>,
  foods: {
    model: "food",
    path: "foods",
    name: "Food",
    input: FoodInput,
    columns: (i) => ({ name: i.name, barcode: i.barcode ?? null, source: "user" }),
    orderBy: [{ name: "asc" }],
    limit: 5000,
    prepare: (i) => (i.ingredients?.length ? { ...i, per100: recipePer100(i.ingredients) } : i),
    extra: (row) => ({ source: row.source, externalId: row.externalId ?? null, mine: row.userId != null, favorite: false, attribution: attribution(row.source as string) }),
  } satisfies Collection<typeof FoodInput>,
  "food-entries": { model: "foodEntry", path: "food-entries", name: "Food entry", input: FoodEntryInput, columns: (i) => ({ date: d(i.date), foodId: i.foodId ?? null }), dateColumn: "date", orderBy: [{ date: "desc" }, { createdAt: "asc" }] } satisfies Collection<typeof FoodEntryInput>,
  meals: { model: "savedMeal", path: "meals", name: "Saved meal", input: SavedMealInput, columns: (i) => ({ name: i.name }), orderBy: [{ name: "asc" }], limit: 500 } satisfies Collection<typeof SavedMealInput>,
  water: { model: "waterEntry", path: "water", name: "Water entry", input: WaterInput, columns: (i) => ({ date: d(i.date) }), dateColumn: "date" } satisfies Collection<typeof WaterInput>,
  "diet-periods": {
    model: "dietPeriod",
    path: "diet-periods",
    name: "Diet period",
    input: DietPeriodInput,
    columns: (i) => ({ startDate: d(i.startDate), endDate: d(i.endDate) }),
    dateColumn: "startDate",
    orderBy: orderDate("startDate"),
    limit: 200,
    check: async (_db, _u, i) => {
      if (i.endDate && i.endDate < i.startDate) throw new HttpError(400, "invalid_range", "The period ends before it starts");
    },
  } satisfies Collection<typeof DietPeriodInput>,
  activity: {
    model: "activityDay",
    path: "activity",
    name: "Activity day",
    input: ActivityInput,
    columns: (i) => ({ date: d(i.date), source: i.source }),
    dateColumn: "date",
    orderBy: orderDate("date"),
    check: async (db, userId, i, id) => {
      const other = await db.activityDay.findFirst({ where: { userId, date: dateToDb(i.date), source: i.source } });
      if (other && other.id !== id) throw new HttpError(409, "already_recorded", "This day already has an entry from this source; change that one");
    },
  } satisfies Collection<typeof ActivityInput>,
  body: { model: "bodyEntry", path: "body", name: "Body entry", input: BodyEntryInput, columns: (i) => ({ date: d(i.date), source: i.source }), dateColumn: "date", orderBy: orderDate("date") } satisfies Collection<typeof BodyEntryInput>,
  reports: {
    model: "healthReport",
    path: "reports",
    name: "Health report",
    input: HealthReportInput,
    columns: (i) => ({ kind: i.kind, title: i.title, date: d(i.date), nextDue: d(i.nextDue) }),
    dateColumn: "date",
    orderBy: orderDate("date"),
    limit: 2000,
    afterWrite: (db, userId, r) => syncReportEvent(db, userId, r as never),
    afterDelete: (db, userId, id) => syncManagedEvent(db, userId, { type: "health_report", id }, null),
  } satisfies Collection<typeof HealthReportInput>,
} as const;

// --- Weekly plan -------------------------------------------------------------------------

/**
 * Creates planned sessions from the weekly plan for the next two weeks. A date
 * that already has a session from the plan (done, skipped, moved away or
 * deleted) is left alone, so a skipped workout never comes back.
 */
export async function ensurePlannedSessions(db: Db, userId: string, today: string, days = 14) {
  const plan = await getPlan(db, userId);
  if (!plan.days.some((day) => day.routineId && !day.rest)) return;
  const routines = new Map((await db.workoutRoutine.findMany({ where: { userId } })).map((r) => [r.id, r]));
  const until = addDays(today, plan.repeat ? days - 1 : 6 - ((weekdayOf(today) + 6) % 7));
  const existing = await db.workoutSession.findMany({ where: { userId, date: { gte: dateToDb(today), lte: dateToDb(until) } }, select: { date: true, externalId: true } });
  const done = new Set(existing.map((s) => s.externalId));
  for (let date = today; date <= until; date = addDays(date, 1)) {
    const slot = plan.days.find((day) => day.weekday === weekdayOf(date));
    const routine = slot?.routineId && !slot.rest ? routines.get(slot.routineId) : undefined;
    const key = `plan:${date}`;
    if (!routine || done.has(key)) continue;
    const data = routine.data as { name: string; exercises: Array<{ exerciseId: string; sets: object[]; restSec: number; notes: string }> };
    await createRecord(db, FITNESS.workouts, userId, {
      date,
      name: data.name,
      routineId: routine.id,
      status: "planned",
      source: "plan",
      externalId: key,
      exercises: data.exercises.map((e) => ({ exerciseId: e.exerciseId, name: exerciseName(e.exerciseId), notes: e.notes, restSec: e.restSec, sets: e.sets.map((s) => ({ ...s, done: false })) })),
    });
  }
}

const LIBRARY = new Map<string, (typeof EXERCISE_LIBRARY)[number]>(EXERCISE_LIBRARY.map((e) => [e.id, e]));
export const exerciseName = (id: string) => LIBRARY.get(id)?.name ?? "Exercise";

export function libraryExercises() {
  return EXERCISE_LIBRARY.map((e) => ({ ...e, muscles: [...e.muscles], custom: false, id: e.id, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }));
}

// --- Foods -------------------------------------------------------------------------------

const attribution = (source: string) => (source === "off" ? FOOD_SOURCES.off.attribution : source === "usda" ? FOOD_SOURCES.usda.attribution : null);

function toFood(row: Row, favorites: Set<string>): Food {
  const food = toRecord(FITNESS.foods, row) as unknown as Food;
  return { ...food, favorite: favorites.has(row.id) };
}

async function cacheProvider(db: Db, source: "off" | "usda", f: ProviderFood): Promise<Row> {
  const { externalId, ...data } = f;
  const body = { ...data, notes: "" };
  return (await db.food.upsert({
    where: { source_externalId: { source, externalId } },
    create: { source, externalId, barcode: f.barcode ?? null, name: f.name, data: body },
    update: { barcode: f.barcode ?? null, name: f.name, data: body },
  })) as unknown as Row;
}

/** The person's foods first, then cached and live public results, without duplicates. */
export async function searchFoods(db: Db, userId: string, q: string) {
  const term = q.trim().slice(0, 100);
  const profile = await getProfile(db, userId);
  const favorites = new Set(profile.favorites);
  if (term.length < 2) return { foods: [], sources: [] };
  const mine = (await db.food.findMany({ where: { userId, name: { contains: term, mode: "insensitive" } }, take: 20, orderBy: { name: "asc" } })) as unknown as Row[];
  const cached = (await db.food.findMany({ where: { userId: null, name: { contains: term, mode: "insensitive" } }, take: 30, orderBy: { updatedAt: "desc" } })) as unknown as Row[];
  const sources: Array<{ source: "off" | "usda"; ok: boolean }> = [];
  let live: Row[] = [];
  if (mine.length + cached.length < 15) {
    const active = profile.foodSources.map((id) => FOOD_SOURCES[id]).filter((s) => s.enabled());
    const results = await Promise.allSettled(active.map((s) => s.search(term)));
    for (const [i, r] of results.entries()) {
      sources.push({ source: active[i].id, ok: r.status === "fulfilled" });
      if (r.status === "fulfilled") for (const f of r.value.slice(0, 15)) live.push(await cacheProvider(db, active[i].id, f));
    }
  }
  const seen = new Set<string>();
  live = live.filter((r) => !cached.some((c) => c.id === r.id));
  const foods = [...mine, ...cached, ...live].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).map((r) => toFood(r, favorites));
  return { foods: foods.slice(0, 50), sources };
}

export async function foodByBarcode(db: Db, userId: string, code: string) {
  if (!/^\d{6,14}$/.test(code)) throw new HttpError(400, "invalid_barcode", "That is not a product barcode");
  const favorites = new Set((await getProfile(db, userId)).favorites);
  const own = (await db.food.findFirst({ where: { userId, barcode: code } })) as unknown as Row | null;
  if (own) return toFood(own, favorites);
  const cached = (await db.food.findFirst({ where: { userId: null, barcode: code } })) as unknown as Row | null;
  if (cached) return toFood(cached, favorites);
  const profile = await getProfile(db, userId);
  for (const id of ["off", "usda"] as const) {
    const source = FOOD_SOURCES[id];
    if (!profile.foodSources.includes(id) || !source.enabled()) continue;
    const hit = await source.barcode(code).catch(() => null);
    if (hit) return toFood(await cacheProvider(db, id, hit), favorites);
  }
  throw notFound("Product");
}

/** My Foods, favourites and recently logged foods. */
export async function myFoods(db: Db, userId: string) {
  const profile = await getProfile(db, userId);
  const favorites = new Set(profile.favorites);
  const own = (await db.food.findMany({ where: { userId }, orderBy: { name: "asc" }, take: 5000 })) as unknown as Row[];
  const recentIds = (await db.foodEntry.findMany({ where: { userId, foodId: { not: null } }, orderBy: { createdAt: "desc" }, take: 200, select: { foodId: true } })).map((r) => r.foodId!);
  const ids = [...new Set([...recentIds, ...profile.favorites])];
  const extra = (await db.food.findMany({ where: { id: { in: ids }, OR: [{ userId }, { userId: null }] } })) as unknown as Row[];
  const byId = new Map([...own, ...extra].map((r) => [r.id, r]));
  return {
    mine: own.map((r) => toFood(r, favorites)),
    favorites: profile.favorites.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r)).map((r) => toFood(r, favorites)),
    recent: [...new Set(recentIds)].slice(0, 30).map((id) => byId.get(id)).filter((r): r is Row => Boolean(r)).map((r) => toFood(r, favorites)),
  };
}

export async function setFavorite(db: Db, userId: string, foodId: string, favorite: boolean) {
  const food = await db.food.findFirst({ where: { id: foodId, OR: [{ userId }, { userId: null }] } });
  if (!food) throw notFound("Food");
  const profile = await getProfile(db, userId);
  const favorites = favorite ? [...new Set([foodId, ...profile.favorites])] : profile.favorites.filter((id) => id !== foodId);
  await writePrefs(db, userId, "fitness", FitnessProfile, DEFAULT_PROFILE, { favorites: favorites.slice(0, 500) });
  return { favorite };
}

/** Copies one meal or a whole day of entries to another date (and meal). */
export async function copyEntries(db: Db, userId: string, body: { from: string; to: string; meal?: string | null; toMeal?: string | null; planned?: boolean }) {
  const rows = await listRecords(db, FITNESS["food-entries"], userId, { from: body.from, to: body.from });
  const pick = rows.filter((r) => !body.meal || r.meal === body.meal);
  if (!pick.length) throw new HttpError(404, "nothing_to_copy", "There is nothing logged to copy");
  const out = [];
  for (const r of pick) {
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = r;
    void [_i, _c, _u];
    out.push(await createRecord(db, FITNESS["food-entries"], userId, { ...rest, date: body.to, meal: body.toMeal ?? r.meal, planned: body.planned ?? false }));
  }
  return { entries: out };
}

export async function logSavedMeal(db: Db, userId: string, mealId: string, body: { date: string; meal: string }) {
  const row = await db.savedMeal.findFirst({ where: { id: mealId, userId } });
  if (!row) throw notFound("Saved meal");
  const items = (row.data as { items: object[] }).items;
  const entries = [];
  for (const item of items) entries.push(await createRecord(db, FITNESS["food-entries"], userId, { ...item, date: body.date, meal: body.meal }));
  return { entries };
}

// --- Health sync -------------------------------------------------------------------------

export async function healthSync(db: Db, userId: string, body: HealthSyncRequest) {
  const source = body.platform;
  for (const day of body.days) {
    const where = { userId_date_source: { userId, date: dateToDb(day.date), source } };
    const current = await db.activityDay.findUnique({ where });
    const data = ActivityInput.parse({ ...(current?.data as object | undefined), ...Object.fromEntries(Object.entries(day).filter(([, v]) => v != null)), source });
    await db.activityDay.upsert({ where, create: { userId, date: dateToDb(day.date), source, data }, update: { data } });
  }
  for (const b of body.body) {
    if (b.weightKg == null && b.bodyFatPct == null) continue;
    const current = await db.bodyEntry.findFirst({ where: { userId, date: dateToDb(b.date), source } });
    const data = BodyEntryInput.parse({ ...(current?.data as object | undefined), ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null)), source });
    if (current) await db.bodyEntry.update({ where: { id: current.id }, data: { data } });
    else await db.bodyEntry.create({ data: { userId, date: dateToDb(b.date), source, data } });
  }
  let imported = 0;
  for (const w of body.workouts) {
    const externalId = `${source}:${w.externalId}`;
    if (await db.workoutSession.findFirst({ where: { userId, externalId } })) continue;
    // A workout already logged by hand at the same time is not imported again.
    const sameDay = await db.workoutSession.findMany({ where: { userId, date: dateToDb(w.date), status: "completed" } });
    const start = Date.parse(w.startedAt);
    if (sameDay.some((s) => {
      const t = (s.data as { startedAt?: string | null }).startedAt;
      return t && Math.abs(Date.parse(t) - start) < 15 * 60_000;
    })) continue;
    await createRecord(db, FITNESS.workouts, userId, { ...w, externalId, status: "completed", source, exercises: [] });
    imported++;
  }
  const now = new Date();
  const conn = await db.healthConnection.findUnique({ where: { userId_deviceId: { userId, deviceId: body.deviceId } } });
  const history = [{ at: now.toISOString(), days: body.days.length, workouts: imported, body: body.body.length }, ...((conn?.history as object[] | undefined) ?? [])].slice(0, 30);
  await db.healthConnection.upsert({
    where: { userId_deviceId: { userId, deviceId: body.deviceId } },
    create: { userId, deviceId: body.deviceId, platform: source, types: body.types, lastSyncAt: now, history },
    update: { platform: source, types: body.types, connected: true, lastSyncAt: now, history },
  });
  return { days: body.days.length, workouts: imported, body: body.body.length };
}

export async function healthConnections(db: Db, userId: string) {
  const rows = await db.healthConnection.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } });
  return { connections: rows.map((r) => ({ deviceId: r.deviceId, platform: r.platform, types: r.types, connected: r.connected, lastSyncAt: r.lastSyncAt?.toISOString() ?? null, history: r.history as never })) };
}

/** Stops syncing from a device; `purge` also deletes what that platform sent. */
export async function disconnectHealth(db: Db, userId: string, deviceId: string, purge: boolean) {
  const conn = await db.healthConnection.findUnique({ where: { userId_deviceId: { userId, deviceId } } });
  if (!conn) throw notFound("Connection");
  await db.healthConnection.update({ where: { id: conn.id }, data: { connected: false } });
  if (purge) {
    await db.activityDay.deleteMany({ where: { userId, source: conn.platform } });
    await db.bodyEntry.deleteMany({ where: { userId, source: conn.platform } });
    await db.workoutSession.deleteMany({ where: { userId, source: conn.platform } });
  }
}

// --- Summaries and insights -----------------------------------------------------------------

type Loaded = Awaited<ReturnType<typeof loadRange>>;

async function loadRange(db: Db, userId: string, from: string, to: string) {
  const range = { from, to };
  const [activity, entries, water, body, workouts, periods, profile, plan] = await Promise.all([
    listRecords(db, FITNESS.activity, userId, range),
    listRecords(db, FITNESS["food-entries"], userId, range),
    listRecords(db, FITNESS.water, userId, range),
    listRecords(db, FITNESS.body, userId, range),
    listRecords(db, FITNESS.workouts, userId, range),
    listRecords(db, FITNESS["diet-periods"], userId, {}),
    getProfile(db, userId),
    getPlan(db, userId),
  ]);
  return { activity, entries, water, body, workouts, periods, profile, plan };
}

function targetsFor(date: string, training: boolean, data: Loaded): Targets {
  const period = data.periods.find((p) => p.startDate <= date && (!p.endDate || p.endDate >= date));
  if (period) return (training ? period.trainingDay : period.restDay) ?? period.targets;
  return (training ? data.profile.trainingDay : data.profile.restDay) ?? data.profile.targets;
}

function summarize(date: string, data: Loaded): DaySummary {
  const day = mergeDay(data.activity.filter((a) => a.date === date), data.profile.sourcePriority);
  const intake = sumNutrients(data.entries.filter((e) => e.date === date && !e.planned).map((e) => e.nutrients as Nutrients));
  const body = mergeDay(data.body.filter((b) => b.date === date), data.profile.sourcePriority);
  const sessions = data.workouts.filter((w) => w.date === date);
  const slot = data.plan.days.find((p) => p.weekday === weekdayOf(date));
  const trainingDay = sessions.some((s) => s.status !== "skipped") || Boolean(slot?.routineId && !slot.rest);
  return {
    date,
    steps: day.steps ?? null,
    activeKcal: day.activeKcal ?? null,
    restingKcal: day.restingKcal ?? null,
    exerciseMin: day.exerciseMin ?? null,
    sleepMin: day.sleepMin ?? null,
    restingHr: day.restingHr ?? null,
    heartRate: day.heartRate ?? null,
    hrv: day.hrv ?? null,
    intake,
    waterMl: data.water.filter((w) => w.date === date).reduce((a, w) => a + w.ml, 0),
    weightKg: body.weightKg ?? null,
    bodyFatPct: body.bodyFatPct ?? null,
    workouts: sessions.filter((s) => s.status === "completed").length,
    trainingDay,
    targets: targetsFor(date, trainingDay, data),
  };
}

const dates = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
};

export async function overview(db: Db, userId: string, date?: string) {
  const today = date ?? (await userToday(db, userId));
  await ensurePlannedSessions(db, userId, today);
  const from = addDays(today, -6);
  const data = await loadRange(db, userId, from, today);
  const week = dates(from, today).map((d) => summarize(d, data));
  const todayWorkout = data.workouts.filter((w) => w.date === today).sort((a, b) => (a.status === "completed" ? 1 : 0) - (b.status === "completed" ? 1 : 0))[0] ?? null;
  const conn = await db.healthConnection.findFirst({ where: { userId, connected: true }, orderBy: { lastSyncAt: "desc" } });
  return { today: week[week.length - 1], todayWorkout, week, profile: data.profile, lastSync: conn?.lastSyncAt?.toISOString() ?? null };
}

const avg = (values: Array<number | null | undefined>) => {
  const v = values.filter((x): x is number => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
};

const minutesOf = (w: { startedAt?: string | null; endedAt?: string | null; pausedSec: number }) =>
  w.startedAt && w.endedAt ? Math.max(0, (Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60_000 - w.pausedSec / 60) : 0;

export async function insights(db: Db, userId: string, from: string, to: string): Promise<Insights> {
  if (to < from) throw new HttpError(400, "invalid_range", "The end date is before the start date");
  if (dates(from, to).length >= 400) throw new HttpError(400, "range_too_long", "Choose a range of 400 days or fewer");
  const data = await loadRange(db, userId, from, to);
  const today = await userToday(db, userId);
  const days = dates(from, to).map((d) => summarize(d, data));
  const logged = days.filter((d) => d.intake.kcal > 0);

  const custom = new Map((await listRecords(db, FITNESS.exercises, userId)).map((e) => [e.id, e]));
  const musclesOf = (id: string): readonly string[] => LIBRARY.get(id)?.muscles ?? custom.get(id)?.muscles ?? [];
  const volumeByMuscle: Record<string, number> = {};
  const completed = data.workouts.filter((w) => w.status === "completed");
  for (const w of completed)
    for (const ex of w.exercises)
      for (const set of ex.sets.filter((s) => s.done)) for (const m of musclesOf(ex.exerciseId)) volumeByMuscle[m] = Math.round((volumeByMuscle[m] ?? 0) + setVolume(set));

  // Personal records come from every completed workout up to the end of the range.
  const all = await listRecords(db, FITNESS.workouts, userId, { to, where: { status: "completed" } });
  const best = new Map<string, Insights["records"][number]>();
  for (const w of all)
    for (const ex of w.exercises)
      for (const s of ex.sets)
        if (s.done && s.weightKg && s.reps) {
          const e1 = estimated1rm(s.weightKg, s.reps);
          const cur = best.get(ex.exerciseId);
          if (!cur || e1 > cur.estimated1rm) best.set(ex.exerciseId, { exerciseId: ex.exerciseId, name: ex.name, weightKg: s.weightKg, reps: s.reps, date: w.date, estimated1rm: e1 });
        }

  const past = data.workouts.filter((w) => w.date <= today);
  const counted = past.filter((w) => w.status === "completed" || w.status === "skipped" || (w.status === "planned" && w.date < today));
  const weights = days.filter((d) => d.weightKg != null).map((d) => ({ date: d.date, value: d.weightKg! }));
  const balance = days.filter((d) => d.intake.kcal > 0 && d.activeKcal != null && d.restingKcal != null).map((d) => d.intake.kcal - d.activeKcal! - d.restingKcal!);
  const first = weights[0]?.value ?? null;
  const last = weights[weights.length - 1]?.value ?? null;
  const target = data.profile.targetWeightKg;

  return {
    from,
    to,
    days,
    averages: {
      steps: avg(days.map((d) => d.steps)),
      kcal: avg(logged.map((d) => d.intake.kcal)),
      protein: avg(logged.map((d) => d.intake.protein)),
      fiber: avg(logged.map((d) => d.intake.fiber)),
      waterMl: avg(days.filter((d) => d.waterMl > 0).map((d) => d.waterMl)),
      sleepMin: avg(days.map((d) => d.sleepMin)),
      restingHr: avg(days.map((d) => d.restingHr)),
    },
    weeklyWeight: weeklyAvg(weights),
    workouts: {
      completed: completed.length,
      planned: data.workouts.filter((w) => w.status === "planned" && w.date >= today).length,
      skipped: data.workouts.filter((w) => w.status === "skipped").length,
      consistency: counted.length ? Math.round((counted.filter((w) => w.status === "completed").length / counted.length) * 100) : null,
      minutes: Math.round(completed.reduce((a, w) => a + minutesOf(w), 0)),
    },
    volumeByMuscle,
    records: [...best.values()].sort((a, b) => b.estimated1rm - a.estimated1rm).slice(0, 30),
    energyBalance: avg(balance),
    dietPeriods: data.periods
      .filter((p) => p.startDate <= to && (!p.endDate || p.endDate >= from))
      .map((p) => {
        const inside = days.filter((d) => d.date >= p.startDate && (!p.endDate || d.date <= p.endDate));
        const w = inside.filter((d) => d.weightKg != null);
        return {
          id: p.id,
          name: p.name,
          days: inside.length,
          avgKcal: avg(inside.filter((d) => d.intake.kcal > 0).map((d) => d.intake.kcal)),
          avgProtein: avg(inside.filter((d) => d.intake.kcal > 0).map((d) => d.intake.protein)),
          weightChangeKg: w.length > 1 ? Math.round((w[w.length - 1].weightKg! - w[0].weightKg!) * 10) / 10 : null,
        };
      }),
    goal: {
      targetWeightKg: target,
      currentKg: last,
      startKg: first,
      progress: target != null && first != null && last != null && first !== target ? Math.max(0, Math.min(100, Math.round(((first - last) / (first - target)) * 100))) : null,
    },
  };
}

function weeklyAvg(points: Array<{ date: string; value: number }>) {
  const groups = new Map<string, number[]>();
  for (const p of points) groups.set(weekStart(p.date), [...(groups.get(weekStart(p.date)) ?? []), p.value]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, v]) => ({ week, avgKg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 }));
}

// --- Export and deletion -----------------------------------------------------------------

export const DATA_TYPES = {
  workouts: ["workouts", "routines", "exercises"],
  nutrition: ["food-entries", "foods", "meals", "water", "diet-periods"],
  activity: ["activity"],
  body: ["body"],
  reports: ["reports"],
} as const;
export type DataType = keyof typeof DATA_TYPES;

export async function exportFitness(db: Db, userId: string, types: DataType[]) {
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), profile: await getProfile(db, userId), plan: await getPlan(db, userId) };
  for (const t of types) for (const key of DATA_TYPES[t]) out[key] = await listRecords(db, FITNESS[key] as unknown as Collection, userId, { limit: 5000 });
  return out;
}

const csvCell = (v: unknown) => {
  const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One CSV table of a single collection, columns from the union of keys. */
export async function exportCsv(db: Db, userId: string, key: keyof typeof FITNESS) {
  const rows = (await listRecords(db, FITNESS[key] as unknown as Collection, userId, { limit: 5000 })) as Array<Record<string, unknown>>;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}

export async function deleteFitnessData(db: Db, userId: string, types: DataType[]) {
  for (const t of types) {
    if (t === "workouts") {
      for (const w of await db.workoutSession.findMany({ where: { userId }, select: { id: true } })) await syncManagedEvent(db, userId, { type: "workout", id: w.id }, null);
      await db.workoutSession.deleteMany({ where: { userId } });
      await db.workoutRoutine.deleteMany({ where: { userId } });
      await db.fitnessExercise.deleteMany({ where: { userId } });
      await db.modulePrefs.deleteMany({ where: { userId, module: "fitness_plan" } });
    }
    if (t === "nutrition") {
      await db.foodEntry.deleteMany({ where: { userId } });
      await db.food.deleteMany({ where: { userId } });
      await db.savedMeal.deleteMany({ where: { userId } });
      await db.waterEntry.deleteMany({ where: { userId } });
      await db.dietPeriod.deleteMany({ where: { userId } });
    }
    if (t === "activity") await db.activityDay.deleteMany({ where: { userId } });
    if (t === "body") await db.bodyEntry.deleteMany({ where: { userId } });
    if (t === "reports") {
      for (const r of await db.healthReport.findMany({ where: { userId }, select: { id: true } })) await syncManagedEvent(db, userId, { type: "health_report", id: r.id }, null);
      await db.healthReport.deleteMany({ where: { userId } });
    }
  }
}

export { ZERO };
