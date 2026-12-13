import { authedRoute } from "@/modules/auth/server/route";
import { requireAdmin, revokeSessions } from "@/modules/admin/server/admin";

export const DELETE = authedRoute<{ id: string }>(async ({ params, user, db }) => revokeSessions(db, await requireAdmin(db, user), params.id));
