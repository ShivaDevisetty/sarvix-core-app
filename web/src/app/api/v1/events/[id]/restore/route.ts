import { authedRoute } from "@/modules/auth/server/route";
import { restoreEvent } from "@/modules/calendar/server/events";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => restoreEvent(db, user.id, params.id));
