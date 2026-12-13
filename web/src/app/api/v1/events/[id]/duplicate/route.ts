import { authedRoute } from "@/modules/auth/server/route";
import { duplicateEvent } from "@/modules/calendar/server/events";
import { json } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ params, user, db }) => json(await duplicateEvent(db, user.id, params.id), { status: 201 }));
