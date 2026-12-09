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
  })
  .openapi("HomeResponse");

export type HomeResponse = z.infer<typeof HomeResponse>;
