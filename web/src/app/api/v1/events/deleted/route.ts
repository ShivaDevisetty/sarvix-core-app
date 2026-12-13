import { authedRoute } from "@/modules/auth/server/route";
import { listDeletedEvents } from "@/modules/calendar/server/events";

export const GET = authedRoute(async ({ user, db }) => listDeletedEvents(db, user.id));
