import { authedRoute } from "@/modules/auth/server/route";
import { CalendarInput } from "@/contract/calendar";
import { createCalendar, listCalendars } from "@/modules/calendar/server/events";
import { json, parseWith, readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => listCalendars(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) =>
  json(await createCalendar(db, user.id, parseWith(CalendarInput, await readJson(request))), { status: 201 }),
);
