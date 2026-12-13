import { z } from "./zod";

export const DatabaseStatus = z
  .enum(["ok", "unavailable", "not_configured"])
  .openapi("DatabaseStatus");

export const HealthResponse = z
  .object({
    status: z.enum(["ok", "degraded"]),
    version: z.string().openapi({ example: "0.1.0" }),
    time: z.iso.datetime().openapi({ example: "2026-12-09T10:00:00.000Z" }),
    database: DatabaseStatus,
  })
  .openapi("HealthResponse");

export type HealthResponse = z.infer<typeof HealthResponse>;
