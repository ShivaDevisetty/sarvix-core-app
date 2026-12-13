import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { RecordEventRequest } from "@/contract/vault";
import { listEvents, recordEvent } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => listEvents(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) => recordEvent(db, user.id, parseWith(RecordEventRequest, await readJson(request))));
