import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { RecoverRequest } from "@/contract/vault";
import { recover, recoveryWraps } from "@/modules/vault/server/vault";

export const GET = authedRoute(({ user, db }) => recoveryWraps(db, user.id));

export const POST = authedRoute(async ({ request, user, db }) => recover(db, user.id, parseWith(RecoverRequest, await readJson(request))));
