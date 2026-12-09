import { authedRoute } from "@/modules/auth/server/route";
import { searchFoods } from "@/modules/fitness/server/fitness";

export const GET = authedRoute(async ({ url, user, db }) => searchFoods(db, user.id, url.searchParams.get("q") ?? ""));
