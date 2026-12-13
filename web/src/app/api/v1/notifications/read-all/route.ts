import { authedRoute } from "@/modules/auth/server/route";
import { markAllRead } from "@/modules/notifications/server/notifications";

export const POST = authedRoute(async ({ user, db }) => markAllRead(db, user.id));
