import { authedRoute } from "@/modules/auth/server/route";
import { confirmRecovery } from "@/modules/vault/server/vault";

export const POST = authedRoute(({ user, db }) => confirmRecovery(db, user.id));
