import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_TRAVEL_PREFS, type Expense, ExpenseInput, type Place, PlaceInput, type Trip, TravelPrefs, TripInput } from "@/contract/travel";
import { syncManagedEvent, syncManagedEventSet } from "@/modules/calendar/server/events";
import { createRecord, type Collection, d, listRecords, ownRow, readPrefs, toRecord, updateRecord, userToday, writePrefs, type Row } from "@/server/records";
import { HttpError, notFound } from "@/server/api";
import { tripBudget, tripPhase } from "../logic";
import { convert } from "@/lib/money";
import { rateCache } from "@/modules/cashflow/server/rates";

type Db = PrismaClient;

/**
 * Travel (docs/adr/0016). Trips keep their itinerary, transport, reservations
 * and checklists in one body; passports and visas are My IDs references only.
 */

async function syncTripEvents(db: Db, userId: string, trip: Trip) {
  // The trip stays on the Calendar as a record once it is over; only a
  // cancelled trip leaves it. The reminder switch only turns reminders off.
  const live = trip.status !== "cancelled";
  const remind = trip.reminders && trip.status !== "completed";
  await syncManagedEvent(db, userId, { type: "trip", id: trip.id }, live ? { title: `Trip: ${trip.name}`, date: trip.startDate, endDate: trip.endDate, reminderDays: remind ? [...trip.reminderDays, 0] : [], color: "blue" } : null);
  const label = { flight: "Flight", train: "Train", bus: "Bus", car: "Drive", ferry: "Ferry", other: "Travel" } as const;
  await syncManagedEventSet(db, userId, "trip_transport", `${trip.id}:`, trip.transport.map((t) => ({
    id: t.id,
    event: live ? { title: `${label[t.kind]}${t.to ? ` to ${t.to}` : ""}${t.departTime ? ` ${t.departTime}` : ""}`, date: t.departDate, reminderDays: remind ? [1, 0] : [], color: "blue" } : null,
  })));
  await syncManagedEventSet(db, userId, "trip_reservation", `${trip.id}:`, trip.reservations.map((r) => ({
    id: r.id,
    event: live ? { title: r.kind === "hotel" ? `Check in: ${r.name}` : r.name, date: r.date, endDate: r.endDate ?? undefined, reminderDays: remind ? [1] : [], color: "blue" } : null,
  })));
}

async function clearTripEvents(db: Db, userId: string, id: string) {
  await syncManagedEvent(db, userId, { type: "trip", id }, null);
  await syncManagedEventSet(db, userId, "trip_transport", `${id}:`, []);
  await syncManagedEventSet(db, userId, "trip_reservation", `${id}:`, []);
}

/** One notification per trip and level (near, over) when the budget is reached. */
async function budgetAlert(db: Db, userId: string, tripId: string) {
  const { trip, budget } = await tripSummary(db, userId, tripId);
  if (budget.alert === "none") return;
  const sourceId = `${tripId}:${budget.alert}`;
  if (await db.notification.findFirst({ where: { userId, sourceType: "trip_budget", sourceId } })) return;
  await db.notification.create({
    data: {
      userId,
      kind: "system",
      title: budget.alert === "over" ? `Over budget: ${trip.name}` : `${Math.round(budget.progress ?? 0)}% of the budget spent: ${trip.name}`,
      body: "Open the trip to see spending by category.",
      link: `/travel/trips/${tripId}?tab=budget`,
      sourceType: "trip_budget",
      sourceId,
    },
  });
}

export const TRAVEL = {
  places: {
    model: "place",
    path: "places",
    name: "Place",
    input: PlaceInput,
    columns: (i) => ({ name: i.name, country: i.country, status: i.status }),
    orderBy: [{ name: "asc" }],
    limit: 5000,
    afterDelete: async (db, userId, id) => {
      for (const row of await db.trip.findMany({ where: { userId } })) {
        const data = row.data as Trip;
        if (data.placeIds.includes(id)) await db.trip.update({ where: { id: row.id }, data: { data: { ...data, placeIds: data.placeIds.filter((p) => p !== id) } } });
      }
    },
  } satisfies Collection<typeof PlaceInput>,
  trips: {
    model: "trip",
    path: "trips",
    name: "Trip",
    input: TripInput,
    columns: (i) => ({ name: i.name, startDate: d(i.startDate), endDate: d(i.endDate), status: i.status }),
    dateColumn: "startDate",
    orderBy: [{ startDate: "desc" }],
    limit: 2000,
    extra: (row) => ({ completedAt: (row.completedAt as Date | null)?.toISOString() ?? null, milestoneId: (row.milestoneId as string | null) ?? null }),
    check: async (db, userId, i) => {
      if (i.endDate < i.startDate) throw new HttpError(400, "invalid_range", "The trip ends before it starts");
      if (i.placeIds.length && (await db.place.count({ where: { userId, id: { in: i.placeIds } } })) !== new Set(i.placeIds).size) throw notFound("Place");
      if (i.idDocIds.length && (await db.idDocument.count({ where: { userId, id: { in: i.idDocIds } } })) !== new Set(i.idDocIds).size) throw notFound("ID document");
    },
    afterWrite: (db, userId, t) => syncTripEvents(db, userId, t as unknown as Trip),
    afterDelete: (db, userId, id) => clearTripEvents(db, userId, id),
  } satisfies Collection<typeof TripInput>,
  expenses: {
    model: "tripExpense",
    path: "expenses",
    name: "Expense",
    input: ExpenseInput,
    columns: (i) => ({ tripId: i.tripId, date: d(i.date) }),
    dateColumn: "date",
    check: async (db, userId, i) => {
      if (!(await db.trip.findFirst({ where: { id: i.tripId, userId } }))) throw notFound("Trip");
      if (i.personalShare != null && i.personalShare > i.amount) throw new HttpError(400, "invalid_share", "Your share is more than the whole expense");
    },
    afterWrite: (db, userId, e) => budgetAlert(db, userId, (e as unknown as Expense).tripId),
  } satisfies Collection<typeof ExpenseInput>,
} as const;

export const getPrefs = (db: Db, userId: string) => readPrefs(db, userId, "travel", TravelPrefs, DEFAULT_TRAVEL_PREFS);
export const updatePrefs = (db: Db, userId: string, patch: unknown) => writePrefs(db, userId, "travel", TravelPrefs, DEFAULT_TRAVEL_PREFS, patch);

export async function tripSummary(db: Db, userId: string, id: string) {
  const trip = toRecord(TRAVEL.trips, await ownRow(db, TRAVEL.trips as unknown as Collection, userId, id)) as unknown as Trip;
  const expenses = (await listRecords(db, TRAVEL.expenses, userId, { where: { tripId: id } })) as unknown as Expense[];
  const places = trip.placeIds.length ? ((await listRecords(db, TRAVEL.places, userId, { where: { id: { in: trip.placeIds } } })) as unknown as Place[]) : [];
  const today = await userToday(db, userId);
  // Other currencies are converted at each expense date's Cashflow rate, looked up once per currency and day.
  const rate = rateCache(db as PrismaClient, userId);
  const rates = new Map<Expense, string | null>();
  await Promise.all(expenses.filter((e) => e.currency !== trip.currency).map(async (e) => rates.set(e, (await rate(e.currency, trip.currency, e.date)).rate)));
  const toTrip = (e: Expense, share: number) => {
    const r = rates.get(e);
    return r ? Number(convert(BigInt(share), e.currency, trip.currency, r)) : null;
  };
  return { trip, expenses, places, budget: tripBudget(trip, expenses, today, toTrip) };
}

export async function travelOverview(db: Db, userId: string) {
  const today = await userToday(db, userId);
  const places = (await listRecords(db, TRAVEL.places, userId)) as unknown as Place[];
  const trips = (await listRecords(db, TRAVEL.trips, userId)) as unknown as Trip[];
  const visited = places.filter((p) => p.status === "visited");
  const by = (phase: string) => trips.filter((t) => tripPhase(t, today) === phase);
  return {
    places,
    upcoming: by("upcoming").sort((a, b) => a.startDate.localeCompare(b.startDate)),
    current: by("current"),
    past: by("past"),
    stats: {
      countries: new Set(visited.map((p) => p.country)).size,
      cities: visited.filter((p) => p.kind === "city").length,
      trips: trips.filter((t) => t.status === "completed").length,
      wishlist: places.filter((p) => p.status === "wishlist").length,
    },
    prefs: await getPrefs(db, userId),
  };
}

/**
 * Marks a trip completed. Its places can become visited (with a visit for the
 * trip's dates) and it can become a My Journey travel milestone.
 */
export async function completeTrip(db: Db, userId: string, id: string, body: { markVisited: boolean; addMilestone: boolean; today: string }) {
  const { trip, places, budget } = await tripSummary(db, userId, id);
  if (body.markVisited) {
    for (const p of places) {
      const visits = p.visits.some((v) => v.tripId === id) ? p.visits : [...p.visits, { start: trip.startDate, end: trip.endDate, tripId: id }];
      await updateRecord(db, TRAVEL.places, userId, p.id, { status: "visited", visits });
    }
  }
  let milestoneId = trip.milestoneId;
  if (body.addMilestone && !milestoneId) {
    const { JOURNEY } = await import("@/modules/journey/server/journey");
    const countries = [...new Set(places.map((p) => p.country))];
    const spent = budget.spent ? ` Personal cost: ${(budget.spent / 100).toFixed(2)} ${budget.currency}.` : "";
    const m = await createRecord(db, JOURNEY.milestones, userId, {
      kind: "travel",
      title: trip.name,
      startDate: trip.startDate,
      endDate: trip.endDate,
      status: "past",
      location: places.map((p) => p.name).join(", ").slice(0, 160),
      country: countries.length === 1 ? countries[0] : null,
      description: `${trip.notes ? `${trip.notes}\n\n` : ""}${places.length} places.${spent}`.slice(0, 20_000),
      source: { type: "trip", id },
    });
    milestoneId = m.id;
  }
  const row = await updateRecord(db, TRAVEL.trips, userId, id, { status: "completed" }, { completedAt: new Date(), milestoneId });
  return { ...row, completedAt: new Date().toISOString(), milestoneId } as unknown as Trip;
}

export async function deleteTravelData(db: Db, userId: string) {
  for (const t of await db.trip.findMany({ where: { userId }, select: { id: true } })) await clearTripEvents(db, userId, t.id);
  await db.tripExpense.deleteMany({ where: { userId } });
  await db.trip.deleteMany({ where: { userId } });
  await db.place.deleteMany({ where: { userId } });
}

export type { Row };
