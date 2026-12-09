import { authedRoute } from "@/modules/auth/server/route";
import { syncGoogle } from "@/modules/calendar/server/google";

export const POST = authedRoute(async ({ user, db }) => syncGoogle(db, user.id));
