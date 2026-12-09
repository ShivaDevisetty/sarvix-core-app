import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { MasterAuth } from "@/contract/vault";
import { unlock } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => unlock(db, user.id, parseWith(MasterAuth, await readJson(request)).authMaster));
