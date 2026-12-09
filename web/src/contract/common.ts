import { z } from "./zod";

/** Error body returned by every API endpoint on failure. */
export const ApiError = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: "validation_failed" }),
      message: z.string().openapi({ example: "email is required" }),
    }),
  })
  .openapi("ApiError");

export type ApiError = z.infer<typeof ApiError>;

export const LocalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), "Not a real date")
  .openapi({ example: "2026-12-09" });

export const LocalTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)")
  .openapi({ example: "09:30" });

export const Tags = z.array(z.string().trim().min(1).max(40)).max(20);

/** Repeat rule for events and tasks. The start date is the first occurrence. */
export const Recurrence = z
  .object({
    freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.int().min(1).max(365).default(1),
    weekdays: z.array(z.int().min(0).max(6)).max(7).nullish().describe("Weekly only; 0 = Sunday"),
    until: LocalDate.nullish(),
    count: z.int().min(1).max(1000).nullish(),
  })
  .openapi("Recurrence");

export type Recurrence = z.infer<typeof Recurrence>;
