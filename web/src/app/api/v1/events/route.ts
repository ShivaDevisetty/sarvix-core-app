import { authedRoute } from "@/modules/auth/server/route";
import { EventInput } from "@/contract/calendar";
import { LocalDate } from "@/contract/common";
import { createEvent, listOccurrences } from "@/modules/calendar/server/events";
import { json, parseWith, readJson } from "@/server/api";
import { clientId, withoutId } from "@/server/sync";

/** Occurrences overlapping [from, to), dates in the account's time zone. */
export const GET = authedRoute(async ({ url, user, db }) => {
  const p = url.searchParams;
  return listOccurrences(db, user.id, {
    from: parseWith(LocalDate, p.get("from")),
    to: parseWith(LocalDate, p.get("to")),
    calendarIds: p.getAll("calendarId"),
    q: p.get("q") ?? undefined,
  });
});

export const POST = authedRoute(async ({ request, user, db }) => {
  const body = await readJson(request);
  return json(await createEvent(db, user.id, parseWith(EventInput, withoutId(body)), clientId(body)), { status: 201 });
});
