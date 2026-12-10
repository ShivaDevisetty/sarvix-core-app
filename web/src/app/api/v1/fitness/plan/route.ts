import { authedRoute } from "@/modules/auth/server/route";
import { getPlan, updatePlan } from "@/modules/fitness/server/fitness";
import { readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => getPlan(db, user.id));
export const PUT = authedRoute(async ({ request, user, db }) => updatePlan(db, user.id, await readJson(request)));
