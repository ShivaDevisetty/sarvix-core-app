import { authedRoute } from "@/modules/auth/server/route";
import { journeyOverview } from "@/modules/journey/server/journey";

export const GET = authedRoute(async ({ user, db }) => journeyOverview(db, user.id));
