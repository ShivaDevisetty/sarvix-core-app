import { timingSafeEqual } from "node:crypto";
import { syncDueGoogle } from "@/modules/calendar/server/google";
import { runRecurring } from "@/modules/cashflow/server/ledger";
import { runBills } from "@/modules/cashflow/server/planning";
import { dailyRatesDue } from "@/modules/cashflow/server/rates";
import { purgeFiles } from "@/modules/files/server/files";
import { purgeExpired, runDueReminders } from "@/modules/notifications/server/reminders";
import { purgeVaultTrash } from "@/modules/vault/server/vault";
import { runSnapshots } from "@/modules/wealth/server/wealth";
import { apiError, json } from "@/server/api";
import { cronInterval, minuteDue } from "@/server/cron";
import { requireDb } from "@/server/db";
import { pruneAppliedOps } from "@/server/sync";

/**
 * Called every minute by the Workers cron trigger (web/worker.ts), or every
 * CRON_INTERVAL_MINUTES on the free test site (web/test-cron), with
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
  const now = new Date();
  const hourly = minuteDue(now, 0);
  const purged = hourly ? await purgeExpired(db) : null;
  const files = hourly ? await purgeFiles(db) : null;
  const vault = hourly ? await purgeVaultTrash(db) : null;
  const ops = hourly ? await pruneAppliedOps(db) : null;
  // Cashflow: recurring entries and bills once an hour, exchange rates daily.
  const recurring = hourly ? await runRecurring(db) : null;
  const bills = hourly ? await runBills(db) : null;
  const rates = await dailyRatesDue(db, now);
  const snapshots = hourly ? await runSnapshots(db) : null;
  // Google Calendar: each connection at most every 15 minutes.
  const calendars = now.getUTCMinutes() % 5 === 0 || cronInterval() >= 5 ? await syncDueGoogle(db) : null;
  return json({ reminders, purged, files, vault, ops, calendars, recurring, bills, rates, snapshots });
}
