import { authedRoute } from "@/modules/auth/server/route";
import { travelOverview } from "@/modules/travel/server/travel";

export const GET = authedRoute(async ({ user, db }) => travelOverview(db, user.id));
