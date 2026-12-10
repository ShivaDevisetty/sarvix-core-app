import { z } from "./zod";

/** Offline sync (docs/adr/0006). */
export const SyncState = z
  .object({
    counters: z.record(z.string(), z.int()).describe("Change counter per module; refresh a module's saved data when its counter moves"),
    serverTime: z.string().describe("ISO time on the server"),
  })
  .openapi("SyncState");
