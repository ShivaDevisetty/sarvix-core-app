import { LocalDate, LocalTime, Tags } from "./common";
import { z } from "./zod";

/**
 * Travel (docs/adr/0016). Amounts are integer minor units in their own currency
 * (ADR 0004). Until Cashflow lands, totals are kept per currency; nothing is
 * converted.
 */

const Meta = { id: z.string(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };
const Country = z.string().regex(/^[A-Z]{2}$/, "Use a two-letter country code");
const Currency = z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code");
const Minor = z.int().min(0).max(1_000_000_000_000);
export const Link = z.object({ label: z.string().max(80).default(""), url: z.url().max(2000) });

export const PLACE_STATUS = ["visited", "planned", "wishlist"] as const;
export const PlaceInput = z
  .object({
    kind: z.enum(["country", "city", "point"]),
    name: z.string().trim().min(1).max(120),
    country: Country,
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    status: z.enum(PLACE_STATUS),
    visits: z.array(z.object({ start: LocalDate, end: LocalDate.nullish(), tripId: z.string().nullish() })).max(200).default([]),
    notes: z.string().max(4000).default(""),
    links: z.array(Link).max(20).default([]),
    tags: Tags.default([]),
  })
  .strict()
  .openapi("PlaceInput");
export const Place = PlaceInput.extend(Meta).openapi("Place");
export type Place = z.infer<typeof Place>;

export const ItineraryItem = z.object({
  id: z.string().min(1).max(40),
  time: LocalTime.nullish(),
  title: z.string().trim().min(1).max(200),
  placeId: z.string().nullish(),
  notes: z.string().max(2000).default(""),
  link: z.url().max(2000).nullish(),
});
export const TripDay = z.object({ date: LocalDate, items: z.array(ItineraryItem).max(60) });

export const TRANSPORT_KINDS = ["flight", "train", "bus", "car", "ferry", "other"] as const;
export const Transport = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(TRANSPORT_KINDS),
  from: z.string().max(120).default(""),
  to: z.string().max(120).default(""),
  departDate: LocalDate,
  departTime: LocalTime.nullish(),
  arriveDate: LocalDate.nullish(),
  arriveTime: LocalTime.nullish(),
  carrier: z.string().max(80).default(""),
  number: z.string().max(40).default(""),
  reference: z.string().max(80).default(""),
  notes: z.string().max(2000).default(""),
});

export const Reservation = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(["hotel", "rental", "activity", "restaurant", "other"]),
  name: z.string().trim().min(1).max(120),
  date: LocalDate,
  endDate: LocalDate.nullish(),
  reference: z.string().max(80).default(""),
  address: z.string().max(300).default(""),
  link: z.url().max(2000).nullish(),
  notes: z.string().max(2000).default(""),
});

export const ChecklistItem = z.object({ id: z.string().min(1).max(40), text: z.string().trim().min(1).max(200), done: z.boolean().default(false), group: z.string().max(40).default("") });
export const Checklist = z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1).max(80), items: z.array(ChecklistItem).max(300) });

export const EXPENSE_CATEGORIES = ["flights", "accommodation", "food", "transport", "shopping", "activities", "insurance", "visa", "other"] as const;
export const TRIP_STATUS = ["planning", "booked", "ongoing", "completed", "cancelled"] as const;

export const TripInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    startDate: LocalDate,
    endDate: LocalDate,
    status: z.enum(TRIP_STATUS).default("planning"),
    placeIds: z.array(z.string()).max(100).default([]),
    currency: Currency,
    budget: Minor.nullish().describe("Personal budget, minor units"),
    groupBudget: Minor.nullish(),
    categoryBudgets: z.partialRecord(z.enum(EXPENSE_CATEGORIES), Minor).default({}),
    alertPct: z.int().min(1).max(200).default(80),
    notes: z.string().max(10_000).default(""),
    links: z.array(Link).max(40).default([]),
    itinerary: z.array(TripDay).max(370).default([]),
    transport: z.array(Transport).max(100).default([]),
    reservations: z.array(Reservation).max(100).default([]),
    checklists: z.array(Checklist).max(20).default([]),
    idDocIds: z.array(z.string()).max(20).default([]).describe("My IDs references only; nothing is copied"),
    reminders: z.boolean().default(true),
    reminderDays: z.array(z.int().min(0).max(365)).max(5).default([7, 1]),
    tags: Tags.default([]),
  })
  .strict()
  .openapi("TripInput");
export const Trip = TripInput.extend({ ...Meta, completedAt: z.iso.datetime().nullable(), milestoneId: z.string().nullable() }).openapi("Trip");
export type Trip = z.infer<typeof Trip>;

export const ExpenseInput = z
  .object({
    tripId: z.string(),
    date: LocalDate,
    category: z.enum(EXPENSE_CATEGORIES),
    description: z.string().max(200).default(""),
    amount: Minor,
    currency: Currency,
    personalShare: Minor.nullish().describe("Your share of a group expense; defaults to the full amount"),
  })
  .strict()
  .openapi("ExpenseInput");
export const Expense = ExpenseInput.extend(Meta).openapi("Expense");
export type Expense = z.infer<typeof Expense>;

export const CurrencyTotal = z.object({ currency: z.string(), spent: z.int(), byCategory: z.record(z.string(), z.int()) });
export const TripBudget = z
  .object({
    currency: z.string(),
    budget: z.int().nullable(),
    spent: z.int().describe("Personal share in the trip currency"),
    remaining: z.int().nullable(),
    progress: z.number().nullable(),
    dailyAllowance: z.int().nullable(),
    byCategory: z.array(z.object({ category: z.string(), planned: z.int().nullable(), actual: z.int() })),
    otherCurrencies: z.array(CurrencyTotal).describe("Expenses in other currencies with no exchange rate yet, not converted"),
    alert: z.enum(["none", "near", "over"]),
    converted: z
      .array(z.object({ currency: z.string(), spent: z.int(), inTripCurrency: z.int() }))
      .optional()
      .describe("Expenses in other currencies, converted into the trip currency at each expense date's rate and included in spent"),
  })
  .openapi("TripBudget");
export type TripBudget = z.infer<typeof TripBudget>;

export const TripDetail = z.object({ trip: Trip, expenses: z.array(Expense), budget: TripBudget, places: z.array(Place) }).openapi("TripDetail");

export const CompleteTripRequest = z
  .object({ markVisited: z.boolean().default(true), addMilestone: z.boolean().default(false), today: LocalDate })
  .strict()
  .openapi("CompleteTripRequest");

export const ParsedMapLink = z
  .object({ provider: z.enum(["google", "apple", "other"]), lat: z.number().nullable(), lng: z.number().nullable(), name: z.string().nullable() })
  .openapi("ParsedMapLink");

export const TravelPrefs = z
  .object({
    mapApp: z.enum(["google", "apple", "system"]),
    filters: z.array(z.enum(PLACE_STATUS)).max(3),
    view: z.object({ x: z.number(), y: z.number(), k: z.number().min(1).max(40) }).nullable(),
    homeCountry: Country.nullable(),
  })
  .openapi("TravelPrefs");
export type TravelPrefs = z.infer<typeof TravelPrefs>;
export const DEFAULT_TRAVEL_PREFS: TravelPrefs = { mapApp: "google", filters: ["visited", "planned", "wishlist"], view: null, homeCountry: null };

export const TravelOverview = z
  .object({
    places: z.array(Place),
    upcoming: z.array(Trip),
    current: z.array(Trip),
    past: z.array(Trip),
    stats: z.object({ countries: z.int(), cities: z.int(), trips: z.int(), wishlist: z.int() }),
    prefs: TravelPrefs,
  })
  .openapi("TravelOverview");
export type TravelOverview = z.infer<typeof TravelOverview>;
export type ParsedMapLink = z.infer<typeof ParsedMapLink>;
export type TripDetail = z.infer<typeof TripDetail>;
