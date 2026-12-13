import { authedRoute } from "@/modules/auth/server/route";
import { HealthSyncRequest } from "@/contract/fitness";
import { healthSync } from "@/modules/fitness/server/fitness";
import { parseWith, readJson } from "@/server/api";

export const POST = authedRoute(async ({ request, user, db }) => healthSync(db, user.id, parseWith(HealthSyncRequest, await readJson(request))));
