import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { ViewAuth } from "@/contract/vault";
import { verifyView } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => verifyView(db, user.id, parseWith(ViewAuth, await readJson(request)).authView));
