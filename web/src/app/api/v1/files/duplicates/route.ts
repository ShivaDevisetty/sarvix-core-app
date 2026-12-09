import { authedRoute } from "@/modules/auth/server/route";
import { duplicateGroups } from "@/modules/files/server/files";

export const GET = authedRoute(async ({ user, db }) => duplicateGroups(db, user.id));
