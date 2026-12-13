import { authedRoute } from "@/modules/auth/server/route";
import { myFoods } from "@/modules/fitness/server/fitness";

export const GET = authedRoute(async ({ user, db }) => myFoods(db, user.id));
