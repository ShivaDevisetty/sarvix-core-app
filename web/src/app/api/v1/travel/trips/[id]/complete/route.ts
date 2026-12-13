import { authedRoute } from "@/modules/auth/server/route";
import { CompleteTripRequest } from "@/contract/travel";
import { completeTrip } from "@/modules/travel/server/travel";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute<{ id: string }>(async ({ request, params, user, db }) => completeTrip(db, user.id, params.id, parseWith(CompleteTripRequest, await readJson(request))));
