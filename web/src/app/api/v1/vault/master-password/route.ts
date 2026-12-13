import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ChangeMasterRequest } from "@/contract/vault";
import { changeMaster } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => changeMaster(db, user.id, parseWith(ChangeMasterRequest, await readJson(request))));
