import { authedRoute } from "@/modules/auth/server/route";
import { storageStatus } from "@/modules/storage/server/connection";

export const GET = authedRoute(async ({ user, db }) => storageStatus(db, user.id));
