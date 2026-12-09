import { MANAGED_MODULES } from "@/lib/managed-events";
import { LocalDate, LocalTime, Recurrence } from "./common";
import { z } from "./zod";

export const CALENDAR_COLORS = ["blue", "green", "red", "orange", "purple", "teal", "pink", "gray"] as const;

export const CalendarSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    color: z.enum(CALENDAR_COLORS),
    isDefault: z.boolean(),
    visible: z.boolean(),
  })
  .openapi("Calendar");

export type CalendarSchema = z.infer<typeof CalendarSchema>;

export const CalendarInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    color: z.enum(CALENDAR_COLORS),
    visible: z.boolean(),
  })
  .partial()
  .strict()
  .openapi("CalendarInput");

const ReminderMinutes = z.array(z.int().min(0).max(40_320)).max(5).describe("Minutes before the start; 1440 = one day");

export const Event = z
  .object({
    id: z.string(),
    calendarId: z.string(),
    title: z.string(),
    description: z.string(),
    location: z.string().nullable(),
    color: z.enum(CALENDAR_COLORS).nullable(),
    allDay: z.boolean(),
    timeZone: z.string(),
    startDate: LocalDate,
    startTime: LocalTime.nullable(),
    endDate: LocalDate.describe("Last day, inclusive"),
    endTime: LocalTime.nullable(),
    recurrence: Recurrence.nullable(),
    reminderMinutes: z.array(z.int()),
    managedBy: z.enum(MANAGED_MODULES).nullable().describe("Read-only: kept up to date by this module"),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("Event");

export type Event = z.infer<typeof Event>;

export const EventInput = z
  .object({
    calendarId: z.string().optional(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).optional(),
    location: z.string().max(300).nullable().optional(),
    color: z.enum(CALENDAR_COLORS).nullable().optional(),
    allDay: z.boolean(),
    timeZone: z.string().optional().describe("Defaults to the account's time zone"),
    startDate: LocalDate,
    startTime: LocalTime.nullable().optional(),
    endDate: LocalDate,
    endTime: LocalTime.nullable().optional(),
    recurrence: Recurrence.nullable().optional(),
    reminderMinutes: ReminderMinutes.optional(),
  })
  .strict()
  .openapi("EventInput");

export type EventInput = z.infer<typeof EventInput>;

/** One occurrence of an event inside the requested range. */
export const Occurrence = z
  .object({
    key: z.string().describe("eventId:startDate, unique per occurrence"),
    eventId: z.string(),
    calendarId: z.string(),
    title: z.string(),
    location: z.string().nullable(),
    color: z.enum(CALENDAR_COLORS),
    allDay: z.boolean(),
    startDate: LocalDate,
    endDate: LocalDate,
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    recurring: z.boolean(),
    managedBy: z.enum(MANAGED_MODULES).nullable(),
  })
  .openapi("Occurrence");

export type Occurrence = z.infer<typeof Occurrence>;

export const OccurrenceList = z
  .object({ from: LocalDate, to: LocalDate, timeZone: z.string(), occurrences: z.array(Occurrence) })
  .openapi("OccurrenceList");

export const CalendarList = z.object({ calendars: z.array(CalendarSchema) }).openapi("CalendarList");

// --- Google Calendar sync (docs/adr/0018) -----------------------------------

export const GoogleCalendarStatus = z
  .object({
    available: z.boolean().describe("False until the server has Google credentials and a token key"),
    connection: z
      .object({
        accountEmail: z.string(),
        status: z.enum(["connected", "reconnect"]),
        syncedAt: z.iso.datetime().nullable(),
        lastError: z.string().nullable(),
        exportEnabled: z.boolean().describe("Sarvix events are copied to a \"Sarvix\" calendar in Google"),
        exportModules: z.array(z.enum(MANAGED_MODULES)).describe("Modules whose events are also copied, with generic titles"),
        calendars: z.array(z.object({ id: z.string(), name: z.string(), imported: z.boolean() })),
      })
      .nullable(),
  })
  .openapi("GoogleCalendarStatus");

export type GoogleCalendarStatus = z.infer<typeof GoogleCalendarStatus>;

export const UpdateGoogleCalendar = z
  .object({
    importCalendarIds: z.array(z.string().min(1).max(300)).max(50),
    exportEnabled: z.boolean(),
    exportModules: z.array(z.enum(MANAGED_MODULES)),
  })
  .partial()
  .strict()
  .openapi("UpdateGoogleCalendar");

export const GoogleSyncResult = z
  .object({ imported: z.int(), exported: z.int(), removed: z.int() })
  .openapi("GoogleSyncResult");

export type GoogleSyncResult = z.infer<typeof GoogleSyncResult>;
