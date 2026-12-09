import { authedRoute } from "@/modules/auth/server/route";
import { readCounters } from "@/server/sync";

export const GET = authedRoute(async ({ user, db }) => ({
  counters: await readCounters(db, user.id),
  serverTime: new Date().toISOString(),
}));
