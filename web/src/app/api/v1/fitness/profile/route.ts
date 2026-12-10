import { authedRoute } from "@/modules/auth/server/route";
import { getProfile, updateProfile } from "@/modules/fitness/server/fitness";
import { readJson } from "@/server/api";

export const GET = authedRoute(async ({ user, db }) => getProfile(db, user.id));
export const PATCH = authedRoute(async ({ request, user, db }) => updateProfile(db, user.id, (await readJson(request)) ?? {}));
