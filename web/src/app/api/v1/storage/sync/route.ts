import { authedRoute } from "@/modules/auth/server/route";
import { syncFiles } from "@/modules/storage/server/connection";

export const POST = authedRoute(async ({ user, db }) => syncFiles(db, user.id));
