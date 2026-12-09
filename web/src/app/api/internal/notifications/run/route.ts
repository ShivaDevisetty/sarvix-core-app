import { timingSafeEqual } from "node:crypto";
import { syncDueGoogle } from "@/modules/calendar/server/google";
import { purgeFiles } from "@/modules/files/server/files";
import { purgeExpired, runDueReminders } from "@/modules/notifications/server/reminders";
import { purgeVaultTrash } from "@/modules/vault/server/vault";
import { apiError, json } from "@/server/api";
import { requireDb } from "@/server/db";
import { pruneAppliedOps } from "@/server/sync";

/**
 * Called every minute by the Workers cron trigger (web/worker.ts) with
 * `Authorization: Bearer $CRON_SECRET`. Outside production, with no secret
 * set, it is open so `pnpm --filter web cron:dev` can drive it locally.
 */
function authorised(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.APP_ENV !== "production";
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  if (!authorised(request)) return apiError(401, "unauthenticated", "Cron secret required");
  const db = requireDb();
  const reminders = await runDueReminders(db);
  // Housekeeping once an hour is plenty.
  const hourly = new Date().getUTCMinutes() === 0;
  const purged = hourly ? await purgeExpired(db) : null;
  const files = hourly ? await purgeFiles(db) : null;
  const vault = hourly ? await purgeVaultTrash(db) : null;
  const ops = hourly ? await pruneAppliedOps(db) : null;
  // Google Calendar: each connection at most every 15 minutes.
  const calendars = new Date().getUTCMinutes() % 5 === 0 ? await syncDueGoogle(db) : null;
  return json({ reminders, purged, files, vault, ops, calendars });
}
