import { authedRoute } from "@/modules/auth/server/route";
import { getPrefs, updatePrefs } from "@/modules/travel/server/travel";
import { readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => getPrefs(db, user.id));
export const PATCH = authedRoute(async ({ request, user, db }) => updatePrefs(db, user.id, (await readJson(request)) ?? {}));
