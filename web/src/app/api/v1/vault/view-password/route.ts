import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ChangeViewRequest } from "@/contract/vault";
import { changeView } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => changeView(db, user.id, parseWith(ChangeViewRequest, await readJson(request))));
