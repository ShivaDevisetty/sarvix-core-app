import { authedRoute } from "@/modules/auth/server/route";
import { EventInput } from "@/contract/calendar";
import { deleteEvent, getEvent, replaceEvent } from "@/modules/calendar/server/events";
import { parseWith, readJson } from "@/server/api";

export const GET = authedRoute<{ id: string }>(async ({ params, user, db }) => getEvent(db, user.id, params.id));

/** Replaces the event; for a repeating event this changes every occurrence. */
export const PUT = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  replaceEvent(db, user.id, params.id, parseWith(EventInput, await readJson(request))),
);

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteEvent(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
