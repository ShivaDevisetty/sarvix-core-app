import { Occurrence } from "./calendar";
import { LocalDate } from "./common";
import { Note } from "./notes";
import { AppNotification } from "./notifications";
import { Task } from "./todo";
import { z } from "./zod";

export const HomeResponse = z
  .object({
    today: LocalDate,
    events: z.array(Occurrence).describe("Today's events"),
    myDay: z.array(Task),
    dueToday: z.array(Task),
    overdueCount: z.int(),
    pinnedNotes: z.array(Note),
    notifications: z.array(AppNotification).describe("Latest unread, up to 3"),
    unreadCount: z.int(),
    fitness: z
      .object({
        steps: z.number().nullable(),
        stepGoal: z.int(),
        kcal: z.number(),
        kcalTarget: z.number(),
        workout: z.object({ id: z.string(), name: z.string(), status: z.string() }).nullable(),
      })
      .nullable()
      .describe("Today's Fitness tiles; null when Fitness is hidden"),
    cashflow: z
      .object({
        currency: z.string(),
        spentMinor: z.string().describe("Spent this month, in minor units"),
        safeMinor: z.string(),
        billsDue: z.int().describe("Bills due in the next two weeks"),
        overdueBills: z.int(),
        privacyMode: z.boolean(),
      })
      .nullable()
      .describe("This month in Cashflow; null until an account is added"),
  })
  .openapi("HomeResponse");

export type HomeResponse = z.infer<typeof HomeResponse>;
