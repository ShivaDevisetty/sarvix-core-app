import { authedRoute } from "@/modules/auth/server/route";
import { getHome } from "@/modules/home/server/home";

export const GET = authedRoute(async ({ user, db }) => getHome(db, user.id));
