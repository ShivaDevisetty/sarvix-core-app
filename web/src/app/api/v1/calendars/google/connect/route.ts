import { authedRoute } from "@/modules/auth/server/route";
import { startGoogleConnect } from "@/modules/calendar/server/google";
import { appUrl } from "@/modules/storage/server/connection";

export const POST = authedRoute(async ({ request, user, db }) => ({ url: await startGoogleConnect(db, user.id, appUrl(request)) }));
