import { authedRoute } from "@/modules/auth/server/route";
import { parseWith, readJson } from "@/server/api";
import { SecurityAlertRequest } from "@/contract/vault";
import { securityAlert } from "@/modules/vault/server/vault";

export const POST = authedRoute(async ({ request, user, db }) => securityAlert(db, user.id, parseWith(SecurityAlertRequest, await readJson(request))));
