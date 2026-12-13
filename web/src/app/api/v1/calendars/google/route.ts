import { UpdateGoogleCalendar } from "@/contract/calendar";
import { authedRoute } from "@/modules/auth/server/route";
import { disconnectGoogle, googleStatus, updateGoogle } from "@/modules/calendar/server/google";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => googleStatus(db, user.id));

export const PATCH = authedRoute(async ({ request, user, db }) => updateGoogle(db, user.id, parseWith(UpdateGoogleCalendar, await readJson(request))));

export const DELETE = authedRoute(async ({ request, user, db }) => {
  await disconnectGoogle(db, user.id, new URL(request.url).searchParams.get("removeCopies") === "1");
  return new Response(null, { status: 204 });
});
