import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ReplaceRecoveryRequest } from "@/contract/vault";
import { replaceRecovery } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => replaceRecovery(db, user.id, parseWith(ReplaceRecoveryRequest, await readJson(request))));
