import { authedRoute } from "@/modules/auth/server/route";
import { healthConnections } from "@/modules/fitness/server/fitness";

export const GET = authedRoute(async ({ user, db }) => healthConnections(db, user.id));
