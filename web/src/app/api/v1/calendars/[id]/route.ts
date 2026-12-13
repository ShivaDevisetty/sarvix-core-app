import { authedRoute } from "@/modules/auth/server/route";
import { CalendarInput } from "@/contract/calendar";
import { deleteCalendar, updateCalendar } from "@/modules/calendar/server/events";
import { parseWith, readJson } from "@/server/api";

export const PATCH = authedRoute<{ id: string }>(async ({ request, params, user, db }) =>
  updateCalendar(db, user.id, params.id, parseWith(CalendarInput, await readJson(request))),
);

/** Deletes the calendar and its events (not the default calendar). */
export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => {
  await deleteCalendar(db, user.id, params.id);
  return new Response(null, { status: 204 });
});
