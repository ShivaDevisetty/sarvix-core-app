import { authedRoute } from "@/modules/auth/server/route";
import { disconnectHealth } from "@/modules/fitness/server/fitness";

/** Stops syncing; ?purge=1 also deletes the data that platform sent. */
export const DELETE = authedRoute<{ deviceId: string }>(async ({ url, params, user, db }) => {
  await disconnectHealth(db, user.id, params.deviceId, url.searchParams.get("purge") === "1");
  return new Response(null, { status: 204 });
});
